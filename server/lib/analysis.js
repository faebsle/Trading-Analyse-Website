// Berechnet für Claude dieselben Kennzahlen, die auch die Website zeigt.
const Ind = require('../../indicators.js');
const bitget = require('./bitget');
const scanner = require('./scanner');

const TIMEFRAMES = ['15m', '1H', '4H', '1D', '1W'];
const r = (x, d = 2) => (x === null || x === undefined || !isFinite(x) ? null : Number(Number(x).toFixed(d)));
const p = (x) => (x === null || x === undefined || !isFinite(x) ? null : Number(Number(x).toPrecision(8)));
const pc = (x, d = 2) => (x === null || x === undefined ? null : r(x * 100, d));
const iso = (sec) => new Date(sec * 1000).toISOString();

// Kerzen kurz zwischenspeichern, damit mehrere Fragen Bitget nicht unnötig belasten
const cache = new Map();
async function candles(symbol, tf) {
  const key = symbol + tf;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 20_000) return hit.bars;
  const bars = await bitget.candles(symbol, tf, 500);
  cache.set(key, { t: Date.now(), bars });
  if (cache.size > 100) cache.delete(cache.keys().next().value);
  return bars;
}

function symbolOf(input) {
  const s = String(input || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const sym = s.endsWith('USDT') ? s : s + 'USDT';
  if (!scanner.latest.length) throw new Error('Der Server hat noch keine Daten von Bitget. Bitte in einer Minute nochmal.');
  if (!scanner.latest.some((t) => t.symbol === sym)) throw new Error(`"${input}" gibt es nicht als USDT-Future auf Bitget.`);
  return sym;
}

function short(m) {
  return {
    coin: m.symbol.replace(/USDT$/, ''), kurs: p(m.price),
    aenderung_24h_prozent: pc(m.change24h), aenderung_1h_prozent: pc(m.price1h),
    funding_prozent: pc(m.funding, 4),
    open_interest_usd: r(m.oi * m.price, 0), oi_1h_prozent: pc(m.oi1h), oi_4h_prozent: pc(m.oi4h),
    volumen_24h_usd: r(m.volume, 0),
  };
}

// Rückblick: ähnlicher RSI (±5) auf derselben Seite der EMA 50 – was geschah danach?
function history(bars, rsi, ema50) {
  const n = bars.length;
  if (n < 80 || rsi[n - 1] === null || ema50[n - 1] === null) return null;
  const above = bars[n - 1].close > ema50[n - 1];
  const hits = [];
  for (let i = 50; i < n - 24; i++) {
    if (rsi[i] === null || ema50[i] === null) continue;
    if (Math.abs(rsi[i] - rsi[n - 1]) <= 5 && (bars[i].close > ema50[i]) === above) { hits.push(i); i += 5; }
  }
  const out = { regel: 'RSI ±5 und Kurs auf derselben Seite der EMA 50, letzte 500 Kerzen', treffer: hits.length };
  if (!hits.length) return out;
  for (const h of [6, 24]) {
    const ch = hits.map((i) => bars[i + h].close / bars[i].close - 1);
    out[`nach_${h}_kerzen`] = {
      durchschnitt_prozent: pc(ch.reduce((a, b) => a + b, 0) / ch.length),
      gestiegen_prozent: r((ch.filter((x) => x > 0).length / ch.length) * 100, 0),
      bestes_prozent: pc(Math.max(...ch)), schlechtestes_prozent: pc(Math.min(...ch)),
    };
  }
  return out;
}

async function coin(input, tf) {
  const sym = symbolOf(input);
  const bars = await candles(sym, tf);
  if (!bars.length) throw new Error('Bitget liefert für diesen Coin keine Kerzen.');
  const closes = bars.map((b) => b.close);
  const n = bars.length, last = n - 1;
  const ema20 = Ind.ema(closes, 20), ema50 = Ind.ema(closes, 50), ema200 = Ind.ema(closes, 200);
  const rsi = Ind.rsi(closes), macd = Ind.macd(closes), bb = Ind.bollinger(closes);
  const volAvg = Ind.sma(bars.map((b) => b.vol), 20);
  const recent = bars.slice(-50);
  return {
    markt: short(scanner.coin(sym)),
    zeiteinheit: tf,
    letzte_kerze: { beginn: iso(bars[last].time), hinweis: 'läuft noch', open: p(bars[last].open), high: p(bars[last].high), low: p(bars[last].low), close: p(bars[last].close) },
    indikatoren: {
      ema20: p(ema20[last]), ema50: p(ema50[last]), ema200: p(ema200[last]),
      rsi14: r(rsi[last], 1),
      macd: { linie: p(macd.line[last]), signal: p(macd.signal[last]), histogramm: p(macd.hist[last]) },
      bollinger: { oben: p(bb.upper[last]), mitte: p(bb.mid[last]), unten: p(bb.lower[last]) },
      volumen_letzte_abgeschlossene_kerze_vs_durchschnitt: n > 21 && volAvg[last - 1] ? r(bars[last - 1].vol / volAvg[last - 1]) : null,
    },
    spanne_letzte_50_kerzen: { hoch: p(Math.max(...recent.map((b) => b.high))), tief: p(Math.min(...recent.map((b) => b.low))) },
    rueckblick: history(bars, rsi, ema50),
  };
}

async function rawCandles(input, tf, count) {
  const sym = symbolOf(input);
  const bars = (await candles(sym, tf)).slice(-count);
  return {
    coin: sym.replace(/USDT$/, ''), zeiteinheit: tf, spalten: ['beginn_utc', 'open', 'high', 'low', 'close', 'volumen_coins'],
    kerzen: bars.map((b) => [iso(b.time).slice(0, 16), p(b.open), p(b.high), p(b.low), p(b.close), r(b.vol, 2)]),
  };
}

const FILTERS = {
  squeeze: { f: (m) => m.funding < 0 && m.change24h > 0, s: (a, b) => a.funding - b.funding },
  funding_negativ: { f: (m) => m.funding < -0.0001, s: (a, b) => a.funding - b.funding },
  funding_hoch: { f: (m) => m.funding > 0.0005, s: (a, b) => b.funding - a.funding },
  oi_anstieg_1h: { f: (m) => m.oi1h !== null, s: (a, b) => b.oi1h - a.oi1h },
  gewinner_24h: { f: () => true, s: (a, b) => b.change24h - a.change24h },
  verlierer_24h: { f: () => true, s: (a, b) => a.change24h - b.change24h },
  volumen: { f: () => true, s: (a, b) => b.volume - a.volume },
};
function list(filter, minVolume, limit) {
  const F = FILTERS[filter];
  const all = scanner.latest.filter((t) => t.volume >= minVolume).map((t) => scanner.coin(t.symbol)).filter(F.f).sort(F.s);
  return { filter, treffer_gesamt: all.length, verlauf_minuten: scanner.historyMinutes(), coins: all.slice(0, limit).map(short) };
}

function alarms() {
  return {
    letzter_scan: scanner.lastScan ? new Date(scanner.lastScan).toISOString() : null,
    verlauf_minuten: scanner.historyMinutes(),
    hinweis: scanner.historyMinutes() < 60 ? 'Für 1h-Vergleiche fehlt noch Verlauf, der Server läuft noch keine Stunde.' : undefined,
    treffer: scanner.lastHits.slice(0, 50).map((h) => ({ alarm: h.name, grund: h.why, ...short(h.m) })),
  };
}

// ---------- Externe Quellen: fällt eine aus, kommen die anderen trotzdem ----------
async function get(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}
async function collect(parts) {
  const out = {};
  await Promise.all(Object.entries(parts).map(async ([k, fn]) => {
    try { out[k] = await fn(); } catch (e) { out[k] = { fehler: 'Quelle nicht erreichbar: ' + e.message }; }
  }));
  return out;
}
const slow = new Map(); // Ergebnisse 5 Minuten merken (Abruf-Limits der Gratis-Quellen)
async function cached(key, fn) {
  const hit = slow.get(key);
  if (hit && Date.now() - hit.t < 300_000) return hit.v;
  const v = await fn();
  if (!Object.values(v).some((x) => x && x.fehler)) slow.set(key, { t: Date.now(), v });
  return v;
}

async function market() {
  const ext = await cached('market', () => collect({
    fear_and_greed: async () => {
      const d = (await get('https://api.alternative.me/fng/?limit=8')).data;
      return { heute: Number(d[0].value), einstufung: d[0].value_classification, vor_7_tagen: d[7] ? Number(d[7].value) : null };
    },
    gesamtmarkt: async () => {
      const d = (await get('https://api.coingecko.com/api/v3/global')).data;
      return {
        market_cap_usd: r(d.total_market_cap.usd, 0), aenderung_24h_prozent: r(d.market_cap_change_percentage_24h_usd),
        btc_dominanz_prozent: r(d.market_cap_percentage.btc, 1), eth_dominanz_prozent: r(d.market_cap_percentage.eth, 1),
      };
    },
  }));
  const t = scanner.latest.filter((x) => x.volume >= 1_000_000);
  return {
    ...ext,
    bitget_futures: {
      coins_ab_1_mio_volumen: t.length,
      davon_24h_im_plus: t.filter((x) => x.change24h > 0).length,
      davon_funding_negativ: t.filter((x) => x.funding < 0).length,
    },
    wichtige_coins: ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'].map((s) => scanner.coin(s)).filter(Boolean).map(short),
  };
}

function trend(points) { // [{t (Sekunden), v}] aufsteigend -> jetzt und 30-Tage-Änderung
  const pts = points.filter((x) => isFinite(x.v));
  const last = pts[pts.length - 1];
  if (!last) throw new Error('keine Werte');
  const old = pts.filter((x) => x.t <= last.t - 30 * 86400).pop();
  return { wert: r(last.v, 0), stand: iso(last.t).slice(0, 10), aenderung_30_tage_prozent: old ? pc(last.v / old.v - 1) : null };
}
// Bitcoin-Aktivität: zuerst Coin Metrics (täglich aktuell), blockchain.com nur als Ersatz (hinkt oft Wochen hinterher)
let cmPending = null;
function coinMetrics() {
  if (!cmPending) {
    const start = new Date(Date.now() - 90 * 86400_000).toISOString().slice(0, 10);
    cmPending = get(`https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=TxCnt,AdrActCnt&frequency=1d&page_size=1000&start_time=${start}`)
      .finally(() => { cmPending = null; });
  }
  return cmPending;
}
const activity = (metric, bcName) => async () => {
  try {
    const pts = (await coinMetrics()).data.map((d) => ({ t: Date.parse(d.time.slice(0, 10)) / 1000, v: d[metric] === undefined ? NaN : Number(d[metric]) }));
    return { ...trend(pts), quelle: 'Coin Metrics' };
  } catch (e) {
    const j = await get(`https://api.blockchain.info/charts/${bcName}?timespan=90days&format=json&cors=true`);
    return { ...trend(j.values.map((v) => ({ t: v.x, v: v.y }))), quelle: 'blockchain.com' };
  }
};

function onchain() {
  return cached('onchain', () => collect({
    btc_gebuehren_sat_vb: async () => {
      const f = await get('https://mempool.space/api/v1/fees/recommended');
      return { schnell: f.fastestFee, halbe_stunde: f.halfHourFee, stunde: f.hourFee, sparsam: f.economyFee };
    },
    btc_difficulty: async () => {
      const d = await get('https://mempool.space/api/v1/difficulty-adjustment');
      return { erwartete_aenderung_prozent: r(d.difficultyChange), bloecke_bis_dahin: d.remainingBlocks };
    },
    btc_hashrate_eh_s: async () => {
      const h = await get('https://mempool.space/api/v1/mining/hashrate/3m');
      return trend(h.hashrates.map((x) => ({ t: x.timestamp, v: x.avgHashrate / 1e18 })));
    },
    btc_transaktionen_pro_tag: activity('TxCnt', 'n-transactions'),
    btc_aktive_adressen_pro_tag: activity('AdrActCnt', 'n-unique-addresses'),
    stablecoins_gesamt_usd: async () => {
      const j = await get('https://stablecoins.llama.fi/stablecoincharts/all');
      return trend(j.map((x) => ({ t: Number(x.date), v: Number(x.totalCirculatingUSD && x.totalCirculatingUSD.peggedUSD) })));
    },
    defi_tvl_usd: async () => trend((await get('https://api.llama.fi/v2/historicalChainTvl')).map((x) => ({ t: x.date, v: x.tvl }))),
  }));
}

module.exports = { TIMEFRAMES, FILTERS: Object.keys(FILTERS), coin, rawCandles, list, alarms, market, onchain };
