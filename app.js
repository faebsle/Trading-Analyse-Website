// Trading Analyse – Phase 3 (Light): Chart, Indikatoren, Ampel, Markt, Scanner, Rückblick
// Daten: öffentliche Bitget-API, CoinGecko und alternative.me (alle ohne Schlüssel).
{
  // Basis-Adresse der Bitget-API (falls je eine Weiterleitung nötig wird, nur hier ändern)
  const API = 'https://api.bitget.com';
  const PRODUCT = 'USDT-FUTURES';
  const REFRESH_MS = 10000;          // Chart + Kurse alle 10 Sekunden
  const MARKET_REFRESH_MS = 300000;  // Marktübersicht alle 5 Minuten

  const COLORS = {
    up: '#3FB950', down: '#F85149', ema20: '#E3B341', ema50: '#BC8CFF', bb: '#58A6FF',
    grid: '#1F2630', line: '#2A313C', text: '#9AA4B2', panel: '#161B22',
  };

  const state = {
    symbol: 'BTCUSDT',
    tf: '4H',
    bars: [],                     // alle geladenen Kerzen des aktuellen Coins
    tickers: new Map(),           // symbol -> Ticker-Daten aller Futures-Paare
    watch: loadJSON('watchlist', ['BTCUSDT', 'ETHUSDT', 'SOLUSDT']),
    inds: loadJSON('inds', { ema: true, bb: false, rsi: true, macd: false }),
    fng: null,                    // Fear & Greed (Zahl 0–100)
  };

  const $ = (id) => document.getElementById(id);

  // ---------- Hilfsfunktionen ----------
  function loadJSON(key, fallback) {
    try {
      const v = JSON.parse(localStorage.getItem(key));
      if (v && typeof v === 'object' && (!Array.isArray(fallback) || (Array.isArray(v) && v.length))) return v;
    } catch (e) { /* kein Speicher verfügbar */ }
    return fallback;
  }
  function saveJSON(key, v) {
    try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* egal */ }
  }
  function decimals(p) {
    if (p >= 1000) return 2;
    if (p >= 1) return 4;
    if (p >= 0.01) return 5;
    return 8;
  }
  function fmtPrice(p) {
    const n = Number(p);
    if (!isFinite(n)) return '–';
    return n.toLocaleString('de-DE', { minimumFractionDigits: decimals(n), maximumFractionDigits: decimals(n) });
  }
  function fmtBig(n) {
    n = Number(n);
    if (!isFinite(n)) return '–';
    if (n >= 1e12) return (n / 1e12).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' Bio.';
    if (n >= 1e9) return (n / 1e9).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' Mrd.';
    if (n >= 1e6) return (n / 1e6).toLocaleString('de-DE', { maximumFractionDigits: 2 }) + ' Mio.';
    if (n >= 1e3) return (n / 1e3).toLocaleString('de-DE', { maximumFractionDigits: 1 }) + ' Tsd.';
    return n.toLocaleString('de-DE', { maximumFractionDigits: 2 });
  }
  function pct(x, digits = 2) {
    const n = Number(x) * 100;
    if (!isFinite(n)) return '–';
    return (n > 0 ? '+' : '') + n.toLocaleString('de-DE', { minimumFractionDigits: digits, maximumFractionDigits: digits }) + ' %';
  }
  function num(x, d = 1) { return Number(x).toLocaleString('de-DE', { maximumFractionDigits: d, minimumFractionDigits: d }); }
  function niceName(sym) { return sym.replace(/USDT$/, '') + '/USDT'; }
  function setStatus(text, isErr) {
    const s = $('status');
    s.textContent = text;
    s.classList.toggle('err', !!isErr);
  }

  async function bitget(path) {
    const res = await fetch(API + path);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (json.code !== '00000') throw new Error(json.msg || 'Bitget-Fehler');
    return json.data;
  }

  // ---------- Charts ----------
  function makeChart(el, showTime) {
    return LightweightCharts.createChart(el, {
      autoSize: true,
      layout: { background: { color: COLORS.panel }, textColor: COLORS.text, fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { vertLines: { color: COLORS.grid }, horzLines: { color: COLORS.grid } },
      rightPriceScale: { borderColor: COLORS.line, minimumWidth: 80 },
      timeScale: { borderColor: COLORS.line, timeVisible: true, visible: showTime },
      crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
      localization: { locale: 'de-DE' },
    });
  }

  const chart = makeChart($('chart'), true);
  const candles = chart.addCandlestickSeries({
    upColor: COLORS.up, downColor: COLORS.down, borderVisible: false,
    wickUpColor: COLORS.up, wickDownColor: COLORS.down,
  });
  const volume = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol', lastValueVisible: false, priceLineVisible: false });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });
  const lineOpts = (color, width = 2) => ({ color, lineWidth: width, priceLineVisible: false, lastValueVisible: false, crosshairMarkerVisible: false });
  const ema20 = chart.addLineSeries(lineOpts(COLORS.ema20));
  const ema50 = chart.addLineSeries(lineOpts(COLORS.ema50));
  const bbUp = chart.addLineSeries(lineOpts(COLORS.bb, 1));
  const bbMid = chart.addLineSeries({ ...lineOpts(COLORS.bb, 1), lineStyle: LightweightCharts.LineStyle.Dashed });
  const bbLow = chart.addLineSeries(lineOpts(COLORS.bb, 1));

  const rsiChart = makeChart($('rsiChart'), false);
  const rsiLine = rsiChart.addLineSeries({ ...lineOpts('#BC8CFF'), lastValueVisible: true });
  rsiLine.createPriceLine({ price: 70, color: COLORS.down, lineStyle: LightweightCharts.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });
  rsiLine.createPriceLine({ price: 30, color: COLORS.up, lineStyle: LightweightCharts.LineStyle.Dashed, lineWidth: 1, axisLabelVisible: false });

  const macdChart = makeChart($('macdChart'), false);
  const macdHist = macdChart.addHistogramSeries({ priceLineVisible: false, lastValueVisible: false });
  const macdLine = macdChart.addLineSeries(lineOpts('#58A6FF'));
  const macdSig = macdChart.addLineSeries(lineOpts('#E3B341'));

  // Unter-Charts mit dem Hauptchart mitscrollen lassen
  let syncing = false;
  function sync(from, targets) {
    from.timeScale().subscribeVisibleLogicalRangeChange((r) => {
      if (syncing || !r) return;
      syncing = true;
      targets.forEach((c) => c.timeScale().setVisibleLogicalRange(r));
      syncing = false;
    });
  }
  sync(chart, [rsiChart, macdChart]);
  sync(rsiChart, [chart, macdChart]);
  sync(macdChart, [chart, rsiChart]);

  // Bitget liefert: [Zeit ms, Open, High, Low, Close, Basis-Volumen, Quote-Volumen]
  function toBars(rows) {
    return rows
      .map((r) => ({ time: Math.floor(Number(r[0]) / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], vol: +r[5] }))
      .sort((a, b) => a.time - b.time);
  }
  // Wert-Liste in Chart-Punkte umwandeln; fehlende Werte werden "leere" Punkte,
  // damit alle Charts dieselben Zeitpunkte haben und sauber mitscrollen.
  function series(values) {
    return state.bars.map((b, i) => (values[i] === null || values[i] === undefined ? { time: b.time } : { time: b.time, value: values[i] }));
  }

  let calc = null; // zuletzt berechnete Indikatoren (für die Ampel)

  function drawAll(fit) {
    const bars = state.bars;
    if (!bars.length) return;
    const d = decimals(bars[bars.length - 1].close);
    candles.applyOptions({ priceFormat: { type: 'price', precision: d, minMove: 1 / 10 ** d } });
    candles.setData(bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close })));
    volume.setData(bars.map((b) => ({ time: b.time, value: b.vol, color: b.close >= b.open ? 'rgba(63,185,80,.45)' : 'rgba(248,81,73,.45)' })));

    const closes = bars.map((b) => b.close);
    calc = {
      ema20: Ind.ema(closes, 20),
      ema50: Ind.ema(closes, 50),
      bb: Ind.bollinger(closes, 20, 2),
      rsi: Ind.rsi(closes, 14),
      macd: Ind.macd(closes),
      volSma: Ind.sma(bars.map((b) => b.vol), 20),
    };
    ema20.setData(series(calc.ema20));
    ema50.setData(series(calc.ema50));
    bbUp.setData(series(calc.bb.upper));
    bbMid.setData(series(calc.bb.mid));
    bbLow.setData(series(calc.bb.lower));
    rsiLine.setData(series(calc.rsi));
    macdLine.setData(series(calc.macd.line));
    macdSig.setData(series(calc.macd.signal));
    macdHist.setData(state.bars.map((b, i) => {
      const v = calc.macd.hist[i];
      return v === null ? { time: b.time } : { time: b.time, value: v, color: v >= 0 ? 'rgba(63,185,80,.6)' : 'rgba(248,81,73,.6)' };
    }));

    if (fit) {
      chart.timeScale().fitContent();
      const r = chart.timeScale().getVisibleLogicalRange();
      if (r) { rsiChart.timeScale().setVisibleLogicalRange(r); macdChart.timeScale().setVisibleLogicalRange(r); }
    }
    renderAmpel();
    renderHistory();
  }

  function applyIndicatorVisibility() {
    const s = state.inds;
    ema20.applyOptions({ visible: s.ema });
    ema50.applyOptions({ visible: s.ema });
    [bbUp, bbMid, bbLow].forEach((x) => x.applyOptions({ visible: s.bb }));
    $('rsiWrap').hidden = !s.rsi;
    $('macdWrap').hidden = !s.macd;
    document.querySelectorAll('#inds button').forEach((b) => b.classList.toggle('on', !!s[b.dataset.ind]));
    const r = chart.timeScale().getVisibleLogicalRange();
    if (r) { rsiChart.timeScale().setVisibleLogicalRange(r); macdChart.timeScale().setVisibleLogicalRange(r); }
  }

  let loadId = 0;
  async function loadChart() {
    const id = ++loadId;
    setStatus('Lade ' + niceName(state.symbol) + ' …');
    try {
      const rows = await bitget(`/api/v2/mix/market/candles?symbol=${state.symbol}&productType=${PRODUCT}&granularity=${state.tf}&limit=500`);
      if (id !== loadId) return; // inzwischen anderer Coin gewählt
      state.bars = toBars(rows);
      drawAll(true);
      setStatus('Live · aktualisiert alle 10 Sekunden');
    } catch (e) {
      if (id !== loadId) return;
      setStatus('Daten konnten nicht geladen werden (' + e.message + '). Bitte gleich nochmal versuchen.', true);
    }
  }
  async function refreshChart() {
    const id = loadId;
    try {
      const rows = await bitget(`/api/v2/mix/market/candles?symbol=${state.symbol}&productType=${PRODUCT}&granularity=${state.tf}&limit=3`);
      if (id !== loadId || !state.bars.length) return;
      toBars(rows).forEach((nb) => {
        const last = state.bars[state.bars.length - 1];
        if (nb.time === last.time) state.bars[state.bars.length - 1] = nb;
        else if (nb.time > last.time) state.bars.push(nb);
      });
      drawAll(false);
    } catch (e) { /* beim nächsten Mal erneut */ }
  }

  // ---------- Ticker (Kurs, Funding, Open Interest …) ----------
  async function loadTickers() {
    try {
      const list = await bitget(`/api/v2/mix/market/tickers?productType=${PRODUCT}`);
      state.tickers.clear();
      list.forEach((t) => state.tickers.set(t.symbol, t));
      renderTicker();
      renderWatch();
      renderAmpel();
      renderScanner();
    } catch (e) { /* Fehler zeigt schon der Chart an */ }
  }

  function renderTicker() {
    const t = state.tickers.get(state.symbol);
    $('symbol').textContent = niceName(state.symbol);
    document.title = niceName(state.symbol) + ' · Trading Analyse';
    if (!t) return;
    $('price').textContent = fmtPrice(t.lastPr);
    const ch = $('change');
    ch.textContent = pct(t.change24h) + ' 24h';
    ch.className = 'chg ' + (Number(t.change24h) >= 0 ? 'up' : 'down');
    const f = $('funding');
    f.textContent = pct(t.fundingRate, 4);
    f.className = 'val ' + (Number(t.fundingRate) >= 0 ? 'up' : 'down');
    const oiCoins = Number(t.holdingAmount);
    $('oi').textContent = fmtBig(oiCoins * Number(t.lastPr)) + ' $';
    $('oi').title = fmtBig(oiCoins) + ' ' + state.symbol.replace(/USDT$/, '');
    $('vol').textContent = fmtBig(t.quoteVolume || t.usdtVolume) + ' $';
    $('hl').textContent = fmtPrice(t.high24h) + ' / ' + fmtPrice(t.low24h);
  }

  // ---------- Signal-Ampel ----------
  // Jedes Signal: { name, s: 'bull'|'bear'|'neu'|'na', label, why }
  function signals() {
    const out = [];
    const n = state.bars.length;
    const t = state.tickers.get(state.symbol);
    if (!calc || n < 2) return out;
    const last = state.bars[n - 1];
    const prev = state.bars[n - 2]; // letzte abgeschlossene Kerze
    const e20 = calc.ema20[n - 1], e50 = calc.ema50[n - 1];

    // 1. Trend über EMA 20/50
    if (e20 === null || e50 === null) out.push({ name: 'Trend (EMA)', s: 'na', label: 'zu wenig Daten', why: 'Für EMA 50 braucht es mindestens 50 Kerzen.' });
    else if (last.close > e50 && e20 > e50) out.push({ name: 'Trend (EMA)', s: 'bull', label: 'bullish', why: 'Kurs liegt über EMA 50 und EMA 20 liegt über EMA 50.' });
    else if (last.close < e50 && e20 < e50) out.push({ name: 'Trend (EMA)', s: 'bear', label: 'bearish', why: 'Kurs liegt unter EMA 50 und EMA 20 liegt unter EMA 50.' });
    else out.push({ name: 'Trend (EMA)', s: 'neu', label: 'neutral', why: 'Kurs und EMAs geben kein eindeutiges Bild.' });

    // 2. RSI
    const r = calc.rsi[n - 1];
    if (r === null) out.push({ name: 'RSI', s: 'na', label: 'zu wenig Daten', why: '' });
    else if (r >= 70) out.push({ name: 'RSI', s: 'neu', label: 'überkauft ' + num(r, 0), why: 'RSI über 70: starker Anstieg, Rücksetzer-Gefahr steigt.' });
    else if (r <= 30) out.push({ name: 'RSI', s: 'neu', label: 'überverkauft ' + num(r, 0), why: 'RSI unter 30: starker Abverkauf, Gegenbewegung möglich.' });
    else if (r >= 50) out.push({ name: 'RSI', s: 'bull', label: 'bullish ' + num(r, 0), why: 'RSI zwischen 50 und 70: Käufer haben die Oberhand.' });
    else out.push({ name: 'RSI', s: 'bear', label: 'bearish ' + num(r, 0), why: 'RSI zwischen 30 und 50: Verkäufer haben die Oberhand.' });

    // 3. MACD
    const ml = calc.macd.line[n - 1], ms = calc.macd.signal[n - 1];
    if (ml === null || ms === null) out.push({ name: 'MACD', s: 'na', label: 'zu wenig Daten', why: '' });
    else if (ml > ms) out.push({ name: 'MACD', s: 'bull', label: 'bullish', why: 'MACD-Linie liegt über der Signallinie: Momentum nach oben.' });
    else out.push({ name: 'MACD', s: 'bear', label: 'bearish', why: 'MACD-Linie liegt unter der Signallinie: Momentum nach unten.' });

    // 4. Funding-Rate (konträr gelesen)
    if (!t) out.push({ name: 'Funding', s: 'na', label: 'lädt …', why: '' });
    else {
      const f = Number(t.fundingRate);
      if (f > 0.0005) out.push({ name: 'Funding', s: 'bear', label: 'überhitzt ' + pct(f, 3), why: 'Sehr hohes positives Funding: viele Longs zahlen drauf, Gefahr von Long-Liquidationen.' });
      else if (f < -0.0001) out.push({ name: 'Funding', s: 'bull', label: 'negativ ' + pct(f, 3), why: 'Negatives Funding: Shorts zahlen, mögliches Squeeze-Potenzial nach oben.' });
      else out.push({ name: 'Funding', s: 'neu', label: 'normal ' + pct(f, 3), why: 'Funding im normalen Bereich, keine einseitige Positionierung.' });
    }

    // 5. Volumen der letzten abgeschlossenen Kerze gegenüber dem Durchschnitt
    const vAvg = calc.volSma[n - 2];
    if (!vAvg) out.push({ name: 'Volumen', s: 'na', label: 'zu wenig Daten', why: '' });
    else {
      const ratio = prev.vol / vAvg;
      const txt = num(ratio, 1) + '× Ø';
      if (ratio >= 1.5 && prev.close >= prev.open) out.push({ name: 'Volumen', s: 'bull', label: 'hoch, grün ' + txt, why: 'Letzte Kerze mit deutlich überdurchschnittlichem Volumen und steigendem Kurs.' });
      else if (ratio >= 1.5) out.push({ name: 'Volumen', s: 'bear', label: 'hoch, rot ' + txt, why: 'Letzte Kerze mit deutlich überdurchschnittlichem Volumen und fallendem Kurs.' });
      else out.push({ name: 'Volumen', s: 'neu', label: 'normal ' + txt, why: 'Volumen der letzten Kerze liegt im üblichen Bereich (Ø der letzten 20 Kerzen).' });
    }

    // 6. Fear & Greed (konträr gelesen)
    const g = state.fng;
    if (g === null) out.push({ name: 'Fear & Greed', s: 'na', label: 'lädt …', why: '' });
    else if (g <= 25) out.push({ name: 'Fear & Greed', s: 'bull', label: 'extreme Angst ' + g, why: 'Extreme Angst im Markt: historisch oft eher Kauf- als Verkaufsgelegenheit.' });
    else if (g >= 75) out.push({ name: 'Fear & Greed', s: 'bear', label: 'extreme Gier ' + g, why: 'Extreme Gier im Markt: Überhitzung, Rücksetzer werden wahrscheinlicher.' });
    else out.push({ name: 'Fear & Greed', s: 'neu', label: 'neutral ' + g, why: 'Stimmung im Markt ohne Extrem.' });

    return out;
  }

  // Die Ampel-Zeilen werden nur einmal gebaut und danach nur noch aktualisiert.
  // So bleibt ein aufgeklapptes Signal offen, egal wie oft sich die Werte ändern.
  const ampelRows = new Map(); // Signal-Name -> { li, sig, label, why }

  function ampelRow(name) {
    let row = ampelRows.get(name);
    if (row) return row;
    const li = document.createElement('li');
    const det = document.createElement('details');
    const sum = document.createElement('summary');
    const n = document.createElement('span');
    n.textContent = name;
    const sig = document.createElement('span');
    const dot = document.createElement('span');
    dot.className = 'dot';
    const label = document.createElement('span');
    sig.append(dot, label);
    sum.append(n, sig);
    const why = document.createElement('p');
    why.className = 'why';
    det.append(sum, why);
    li.append(det);
    row = { li, sig, label, why };
    ampelRows.set(name, row);
    return row;
  }

  function renderAmpel() {
    const list = signals();
    const ul = $('ampel');
    list.forEach((x) => {
      const row = ampelRow(x.name);
      row.sig.className = 'sig s-' + x.s;
      row.label.textContent = x.label;
      row.why.textContent = x.why || 'Noch keine Begründung verfügbar.';
      if (row.li.parentNode !== ul) ul.append(row.li);
    });
    const bull = list.filter((x) => x.s === 'bull').length;
    const bear = list.filter((x) => x.s === 'bear').length;
    const badge = $('ampelScore');
    if (!list.length) { badge.textContent = '–'; badge.className = 'badge'; return; }
    if (bull > bear) { badge.textContent = bull + ' von ' + list.length + ' bullish'; badge.className = 'badge bull'; }
    else if (bear > bull) { badge.textContent = bear + ' von ' + list.length + ' bearish'; badge.className = 'badge bear'; }
    else { badge.textContent = 'gemischt'; badge.className = 'badge'; }
  }

  // ---------- Marktübersicht ----------
  const FNG_DE = { 'Extreme Fear': 'Extreme Angst', 'Fear': 'Angst', 'Neutral': 'Neutral', 'Greed': 'Gier', 'Extreme Greed': 'Extreme Gier' };

  async function loadFng() {
    try {
      const res = await fetch('https://api.alternative.me/fng/?limit=1');
      const json = await res.json();
      const d = json.data[0];
      state.fng = Number(d.value);
      $('fngVal').textContent = String(state.fng);
      $('fngLbl').textContent = 'Fear & Greed: ' + (FNG_DE[d.value_classification] || d.value_classification);
      $('fngBar').style.left = Math.max(0, Math.min(100, state.fng)) + '%';
      renderAmpel();
    } catch (e) {
      $('fngLbl').textContent = 'Fear & Greed: nicht erreichbar';
    }
  }

  async function loadGlobal() {
    try {
      const res = await fetch('https://api.coingecko.com/api/v3/global');
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const d = (await res.json()).data;
      $('mcap').textContent = fmtBig(d.total_market_cap.usd) + ' $';
      const c = Number(d.market_cap_change_percentage_24h_usd) / 100;
      $('mcapChg').textContent = pct(c);
      $('mcapChg').className = c >= 0 ? 'up' : 'down';
      $('btcDom').textContent = num(d.market_cap_percentage.btc, 1) + ' %';
      $('ethDom').textContent = num(d.market_cap_percentage.eth, 1) + ' %';
    } catch (e) {
      $('marketSrc').textContent = 'CoinGecko gerade nicht erreichbar (evtl. Abruf-Limit), neuer Versuch in 5 Minuten.';
    }
  }


  // ---------- Was passierte beim letzten Mal? ----------
  const TF_MIN = { '15m': 15, '1H': 60, '4H': 240, '1D': 1440, '1W': 10080 };
  function dur(min) {
    if (min < 60) return min + ' Min.';
    if (min < 1440) return num(min / 60, 0) + ' Std.';
    if (min < 10080) return num(min / 1440, 0) + (min === 1440 ? ' Tag' : ' Tage');
    return num(min / 10080, 0) + (min === 10080 ? ' Woche' : ' Wochen');
  }
  function renderHistory() {
    const intro = $('histIntro');
    const dl = $('histStats');
    dl.textContent = '';
    const n = state.bars.length;
    if (!calc || n < 80) { intro.textContent = 'Zu wenig Kerzen für einen Rückblick.'; return; }
    const rNow = calc.rsi[n - 1];
    const eNow = calc.ema50[n - 1];
    if (rNow === null || eNow === null) { intro.textContent = 'Zu wenig Daten.'; return; }
    const above = state.bars[n - 1].close > eNow;
    const horizons = [6, 24];
    const maxH = Math.max(...horizons);
    const hits = [];
    for (let i = 50; i < n - maxH; i++) {
      const r = calc.rsi[i], e = calc.ema50[i];
      if (r === null || e === null) continue;
      if (Math.abs(r - rNow) <= 5 && (state.bars[i].close > e) === above) {
        hits.push(i);
        i += 5; // überlappende Treffer überspringen
      }
    }
    intro.textContent = 'Lage jetzt: RSI ' + num(rNow, 0) + ', Kurs ' + (above ? 'über' : 'unter') + ' EMA 50. ' +
      (hits.length ? hits.length + ' ähnliche Momente gefunden.' : 'Keine ähnlichen Momente in den geladenen Kerzen.');
    if (!hits.length) return;
    const add = (dt, dd, cls) => {
      const a = document.createElement('dt'); a.textContent = dt;
      const b = document.createElement('dd'); b.textContent = dd; if (cls) b.className = cls;
      dl.append(a, b);
    };
    horizons.forEach((h) => {
      const ch = hits.map((i) => state.bars[i + h].close / state.bars[i].close - 1);
      const avg = ch.reduce((a, b) => a + b, 0) / ch.length;
      const pos = ch.filter((x) => x > 0).length / ch.length;
      const label = 'Nach ' + h + ' Kerzen (' + dur(h * (TF_MIN[state.tf] || 60)) + ')';
      add(label + ' Ø', pct(avg), avg >= 0 ? 'up' : 'down');
      add('… davon gestiegen', num(pos * 100, 0) + ' %');
      add('… beste / schlechteste', pct(Math.max(...ch), 1) + ' / ' + pct(Math.min(...ch), 1));
    });
  }

  // ---------- Scanner ----------
  const PRESETS = {
    squeeze: {
      info: 'Funding negativ (Shorts zahlen) und Kurs trotzdem im Plus: mögliche Short-Squeeze-Kandidaten.',
      filter: (t) => Number(t.fundingRate) < 0 && Number(t.change24h) > 0,
      sort: (a, b) => Number(a.fundingRate) - Number(b.fundingRate),
    },
    fundNeg: {
      info: 'Funding unter −0,01 %: Shorts zahlen an Longs, die Masse ist auf fallende Kurse positioniert.',
      filter: (t) => Number(t.fundingRate) < -0.0001,
      sort: (a, b) => Number(a.fundingRate) - Number(b.fundingRate),
    },
    fundHot: {
      info: 'Funding über +0,05 %: viele gehebelte Longs, Gefahr von Long-Liquidationen.',
      filter: (t) => Number(t.fundingRate) > 0.0005,
      sort: (a, b) => Number(b.fundingRate) - Number(a.fundingRate),
    },
    activity: {
      info: 'Viel 24h-Umsatz im Verhältnis zum Open Interest: ungewöhnlich viel Bewegung im Coin.',
      filter: () => true,
      sort: (a, b) => turnover(b) - turnover(a),
    },
    gainers: {
      info: 'Größte Gewinner der letzten 24 Stunden.',
      filter: () => true,
      sort: (a, b) => Number(b.change24h) - Number(a.change24h),
    },
    losers: {
      info: 'Größte Verlierer der letzten 24 Stunden.',
      filter: () => true,
      sort: (a, b) => Number(a.change24h) - Number(b.change24h),
    },
    all: {
      info: 'Alle Coins, sortiert nach 24h-Volumen.',
      filter: () => true,
      sort: (a, b) => Number(b.quoteVolume) - Number(a.quoteVolume),
    },
  };
  function turnover(t) {
    const oi = Number(t.holdingAmount) * Number(t.lastPr);
    return oi > 0 ? Number(t.quoteVolume) / oi : 0;
  }
  let preset = loadJSON('preset', { p: 'squeeze' }).p;
  if (!PRESETS[preset]) preset = 'squeeze';
  try { const mv = localStorage.getItem('minVol'); if (mv) $('minVol').value = mv; } catch (e) { /* egal */ }

  function renderScanner() {
    if ($('scannerView').hidden) return;
    const P = PRESETS[preset];
    document.querySelectorAll('#presets button').forEach((b) => b.classList.toggle('on', b.dataset.p === preset));
    $('presetInfo').textContent = P.info;
    const minVol = Number($('minVol').value) || 0;
    const rows = [...state.tickers.values()]
      .filter((t) => Number(t.quoteVolume) >= minVol && P.filter(t))
      .sort(P.sort);
    $('scanCount').textContent = state.tickers.size ? rows.length + ' Treffer' : 'lädt …';
    const body = $('scanBody');
    body.textContent = '';
    rows.slice(0, 100).forEach((t) => {
      const tr = document.createElement('tr');
      tr.tabIndex = 0;
      const cells = [
        [t.symbol.replace(/USDT$/, ''), ''],
        [fmtPrice(t.lastPr), 'r'],
        [pct(t.change24h, 1), 'r ' + (Number(t.change24h) >= 0 ? 'up' : 'down')],
        [pct(t.fundingRate, 4), 'r ' + (Number(t.fundingRate) >= 0 ? 'up' : 'down')],
        [fmtBig(t.quoteVolume) + ' $', 'r'],
        [fmtBig(Number(t.holdingAmount) * Number(t.lastPr)) + ' $', 'r'],
        [num(turnover(t), 1) + '×', 'r hide-s'],
      ];
      cells.forEach(([txt, cls]) => {
        const td = document.createElement('td');
        td.textContent = txt;
        if (cls) td.className = cls;
        tr.append(td);
      });
      const open = () => { selectSymbol(t.symbol); location.hash = 'chart'; };
      tr.addEventListener('click', open);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
      body.append(tr);
    });
  }
  $('presets').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (!b) return;
    preset = b.dataset.p;
    saveJSON('preset', { p: preset });
    renderScanner();
  });
  $('minVol').addEventListener('change', () => {
    try { localStorage.setItem('minVol', $('minVol').value); } catch (e) { /* egal */ }
    renderScanner();
  });

  // ---------- Ansichten (Chart / Scanner) ----------
  function route() {
    const view = location.hash === '#scanner' ? 'scanner' : location.hash === '#onchain' ? 'onchain' : 'chart';
    $('chartView').hidden = view !== 'chart';
    $('scannerView').hidden = view !== 'scanner';
    $('onchainView').hidden = view !== 'onchain';
    $('navChart').classList.toggle('active', view === 'chart');
    $('navScanner').classList.toggle('active', view === 'scanner');
    $('navOnchain').classList.toggle('active', view === 'onchain');
    if (view === 'scanner') renderScanner();
    if (view === 'onchain' && typeof OnChain !== 'undefined') OnChain.show();
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  // ---------- Watchlist ----------
  function renderWatch() {
    const ul = $('watchlist');
    ul.textContent = '';
    state.watch.forEach((sym) => {
      const t = state.tickers.get(sym);
      const li = document.createElement('li');
      if (sym === state.symbol) li.className = 'on';

      const pick = document.createElement('button');
      pick.type = 'button';
      pick.className = 'pick';
      const name = document.createElement('b');
      name.textContent = sym.replace(/USDT$/, '');
      const info = document.createElement('span');
      if (t) {
        info.textContent = fmtPrice(t.lastPr) + ' · ' + pct(t.change24h, 1);
        info.className = Number(t.change24h) >= 0 ? 'up' : 'down';
      } else {
        info.textContent = '–';
      }
      pick.append(name, info);
      pick.addEventListener('click', () => selectSymbol(sym));

      const del = document.createElement('button');
      del.type = 'button';
      del.className = 'del';
      del.textContent = '×';
      del.setAttribute('aria-label', sym.replace(/USDT$/, '') + ' aus der Watchlist entfernen');
      del.addEventListener('click', () => {
        state.watch = state.watch.filter((s) => s !== sym);
        saveJSON('watchlist', state.watch);
        renderWatch();
      });

      li.append(pick, del);
      ul.append(li);
    });
  }
  $('addWatch').addEventListener('click', () => {
    if (!state.watch.includes(state.symbol)) {
      state.watch.push(state.symbol);
      saveJSON('watchlist', state.watch);
      renderWatch();
    }
  });

  // ---------- Suche ----------
  const input = $('search');
  const results = $('results');
  function showResults() {
    const q = input.value.trim().toUpperCase();
    results.textContent = '';
    if (!q) { results.hidden = true; return; }
    const hits = [...state.tickers.values()]
      .filter((t) => t.symbol.startsWith(q) || t.symbol.replace(/USDT$/, '').includes(q))
      .sort((a, b) => Number(b.quoteVolume || 0) - Number(a.quoteVolume || 0))
      .slice(0, 12);
    if (!hits.length) {
      const li = document.createElement('li');
      li.className = 'muted';
      li.style.padding = '10px';
      li.textContent = state.tickers.size ? 'Kein Bitget-Futures-Paar gefunden' : 'Coin-Liste noch nicht geladen';
      results.append(li);
    }
    hits.forEach((t) => {
      const li = document.createElement('li');
      const b = document.createElement('button');
      b.type = 'button';
      const n = document.createElement('span');
      n.textContent = niceName(t.symbol);
      const p = document.createElement('span');
      p.textContent = fmtPrice(t.lastPr);
      p.className = 'muted';
      b.append(n, p);
      b.addEventListener('click', () => {
        selectSymbol(t.symbol);
        input.value = '';
        results.hidden = true;
      });
      li.append(b);
      results.append(li);
    });
    results.hidden = false;
  }
  input.addEventListener('input', showResults);
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const first = results.querySelector('button');
      if (first) first.click();
    } else if (e.key === 'Escape') {
      results.hidden = true;
    }
  });
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.search')) results.hidden = true;
  });

  // ---------- Zeiteinheiten & Indikator-Schalter ----------
  $('tfs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tf]');
    if (!b) return;
    state.tf = b.dataset.tf;
    document.querySelectorAll('#tfs button').forEach((x) => x.classList.toggle('on', x === b));
    try { localStorage.setItem('tf', state.tf); } catch (err) { /* egal */ }
    loadChart();
  });
  $('inds').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-ind]');
    if (!b) return;
    state.inds[b.dataset.ind] = !state.inds[b.dataset.ind];
    saveJSON('inds', state.inds);
    applyIndicatorVisibility();
  });

  function selectSymbol(sym) {
    state.symbol = sym;
    try { localStorage.setItem('symbol', sym); } catch (e) { /* egal */ }
    renderTicker();
    renderWatch();
    loadChart();
  }

  // ---------- Start ----------
  try {
    const s = localStorage.getItem('symbol');
    const tf = localStorage.getItem('tf');
    if (s) state.symbol = s;
    if (tf) {
      state.tf = tf;
      document.querySelectorAll('#tfs button').forEach((x) => x.classList.toggle('on', x.dataset.tf === tf));
    }
  } catch (e) { /* egal */ }

  route();
  applyIndicatorVisibility();
  renderWatch();
  renderTicker();
  loadChart();
  loadTickers();
  loadFng();
  loadGlobal();
  setInterval(() => { refreshChart(); loadTickers(); }, REFRESH_MS);
  setInterval(() => { loadFng(); loadGlobal(); }, MARKET_REFRESH_MS);
}
