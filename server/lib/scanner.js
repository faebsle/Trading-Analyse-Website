// Der Scanner: holt regelmäßig alle Bitget-Futures, merkt sich den Verlauf
// und erkennt auffällige Bewegungen.
const config = require('./config');
const bitget = require('./bitget');

const HISTORY_MS = 4.5 * 3600_000;   // so weit zurück wird der Verlauf gehalten
const history = new Map();           // symbol -> [{t, price, oi}]
let latest = [];                     // letzter Abruf aller Ticker
let lastScan = 0;
let lastHits = [];
let rwa = new Set();                 // Aktien/Rohstoffe, alle 6 Stunden aktualisiert
let rwaNext = 0;

// Wert von vor ~ms Millisekunden aus dem Verlauf (oder null, wenn noch zu kurz)
function ago(sym, ms) {
  const h = history.get(sym);
  if (!h || !h.length) return null;
  const target = Date.now() - ms;
  if (h[0].t > target + 120_000) return null; // Verlauf noch nicht lang genug
  let best = h[0];
  for (const p of h) { if (p.t <= target) best = p; else break; }
  return best;
}
const rel = (now, then) => (then && then > 0 ? now / then - 1 : null);

function remember(list) {
  const now = Date.now();
  for (const t of list) {
    let h = history.get(t.symbol);
    if (!h) { h = []; history.set(t.symbol, h); }
    h.push({ t: now, price: t.price, oi: t.oi });
    while (h.length && h[0].t < now - HISTORY_MS) h.shift();
  }
}

// Kennzahlen eines Coins inklusive 1h- und 4h-Veränderungen
function metrics(t) {
  const h1 = ago(t.symbol, 3600_000);
  const h4 = ago(t.symbol, 4 * 3600_000);
  return {
    ...t,
    rwa: rwa.has(t.symbol),
    price1h: h1 ? rel(t.price, h1.price) : null,
    oi1h: h1 ? rel(t.oi, h1.oi) : null,
    oi4h: h4 ? rel(t.oi, h4.oi) : null,
  };
}

// Regeln. Jede liefert null oder einen Text, warum der Coin auffällt.
const RULES = [
  {
    id: 'squeeze', name: '🔥 Squeeze-Kandidat',
    test: (m) => m.funding < -0.0001 && m.price1h !== null && m.price1h > 0.02 && m.oi1h !== null && m.oi1h > 0.03
      ? 'Funding negativ, Kurs steigt und Open Interest wächst: Shorts geraten unter Druck.' : null,
  },
  {
    id: 'oiSpike', name: '📈 Open Interest springt',
    test: (m) => m.oi1h !== null && Math.abs(m.oi1h) >= config.oiSpike1h
      ? `Open Interest ${m.oi1h > 0 ? 'steigt' : 'fällt'} stark innerhalb einer Stunde.` : null,
  },
  {
    id: 'priceMove', name: '⚡ Starke Kursbewegung',
    test: (m) => m.price1h !== null && Math.abs(m.price1h) >= config.priceMove1h
      ? `Kurs ${m.price1h > 0 ? 'steigt' : 'fällt'} stark innerhalb einer Stunde.` : null,
  },
  {
    id: 'fundingHot', name: '🌡️ Funding überhitzt',
    test: (m) => m.funding >= config.fundingHot
      ? 'Sehr hohes Funding: viele gehebelte Longs, Gefahr von Long-Liquidationen.' : null,
  },
];

async function scan() {
  if (Date.now() >= rwaNext) {
    try { rwa = await bitget.rwaSymbols(); rwaNext = Date.now() + 6 * 3600_000; }
    catch (e) { rwaNext = Date.now() + 600_000; console.error('[scan] Aktien-Liste nicht geladen:', e.message); }
  }
  const list = await bitget.tickers();
  latest = list;
  remember(list);
  lastScan = Date.now();
  const hits = [];
  for (const t of list) {
    if (!(t.volume >= config.minVolume)) continue;
    const m = metrics(t);
    for (const r of RULES) {
      const why = r.test(m);
      if (why) hits.push({ rule: r.id, name: r.name, why, m });
    }
  }
  lastHits = hits;
  return hits;
}

function coin(sym) {
  const t = latest.find((x) => x.symbol === sym);
  return t ? metrics(t) : null;
}

module.exports = {
  scan, coin, RULES,
  all() { return latest.map(metrics); },
  get latest() { return latest; },
  get lastScan() { return lastScan; },
  get lastHits() { return lastHits; },
  historyMinutes() {
    let oldest = Date.now();
    for (const h of history.values()) if (h.length && h[0].t < oldest) oldest = h[0].t;
    return Math.round((Date.now() - oldest) / 60000);
  },
};
