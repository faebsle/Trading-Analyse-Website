// Trading Analyse – Phase 1: Chart mit Live-Daten von Bitget
// Alle Daten kommen aus der öffentlichen Bitget-API (kein Schlüssel nötig).
{
  // Basis-Adresse der API. Falls Bitget direkte Abrufe aus dem Browser blockiert,
  // wird hier später die Adresse einer Weiterleitung (z. B. Cloudflare Worker) eingetragen.
  const API = 'https://api.bitget.com';
  const PRODUCT = 'USDT-FUTURES';
  const REFRESH_MS = 10000; // alle 10 Sekunden aktualisieren

  const state = {
    symbol: 'BTCUSDT',
    tf: '4H',
    tickers: new Map(),          // symbol -> Ticker-Daten aller Futures-Paare
    watch: loadWatch(),
  };

  const $ = (id) => document.getElementById(id);

  // ---------- Hilfsfunktionen ----------
  function loadWatch() {
    try {
      const w = JSON.parse(localStorage.getItem('watchlist'));
      if (Array.isArray(w) && w.length) return w;
    } catch (e) { /* kein Speicher verfügbar */ }
    return ['BTCUSDT', 'ETHUSDT', 'SOLUSDT'];
  }
  function saveWatch() {
    try { localStorage.setItem('watchlist', JSON.stringify(state.watch)); } catch (e) { /* egal */ }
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
  function niceName(sym) { return sym.replace(/USDT$/, '') + '/USDT'; }
  function setStatus(text, isErr) {
    const s = $('status');
    s.textContent = text;
    s.classList.toggle('err', !!isErr);
  }

  async function api(path) {
    const res = await fetch(API + path);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const json = await res.json();
    if (json.code !== '00000') throw new Error(json.msg || 'Bitget-Fehler');
    return json.data;
  }

  // ---------- Chart ----------
  const chart = LightweightCharts.createChart($('chart'), {
    autoSize: true,
    layout: { background: { color: '#161B22' }, textColor: '#9AA4B2', fontFamily: 'Inter, system-ui, sans-serif' },
    grid: { vertLines: { color: '#1F2630' }, horzLines: { color: '#1F2630' } },
    rightPriceScale: { borderColor: '#2A313C' },
    timeScale: { borderColor: '#2A313C', timeVisible: true },
    crosshair: { mode: LightweightCharts.CrosshairMode.Normal },
    localization: { locale: 'de-DE' },
  });
  const candles = chart.addCandlestickSeries({
    upColor: '#3FB950', downColor: '#F85149', borderVisible: false,
    wickUpColor: '#3FB950', wickDownColor: '#F85149',
  });
  const volume = chart.addHistogramSeries({ priceFormat: { type: 'volume' }, priceScaleId: 'vol' });
  chart.priceScale('vol').applyOptions({ scaleMargins: { top: 0.8, bottom: 0 } });

  // Bitget liefert: [Zeit ms, Open, High, Low, Close, Basis-Volumen, Quote-Volumen]
  function toBars(rows) {
    return rows
      .map((r) => ({
        time: Math.floor(Number(r[0]) / 1000),
        open: +r[1], high: +r[2], low: +r[3], close: +r[4], vol: +r[5],
      }))
      .sort((a, b) => a.time - b.time);
  }
  function applyBars(bars, full) {
    const c = bars.map(({ time, open, high, low, close }) => ({ time, open, high, low, close }));
    const v = bars.map((b) => ({ time: b.time, value: b.vol, color: b.close >= b.open ? 'rgba(63,185,80,.45)' : 'rgba(248,81,73,.45)' }));
    if (full) {
      const d = decimals(bars.length ? bars[bars.length - 1].close : 1);
      candles.applyOptions({ priceFormat: { type: 'price', precision: d, minMove: 1 / 10 ** d } });
      candles.setData(c);
      volume.setData(v);
    } else {
      c.forEach((x) => candles.update(x));
      v.forEach((x) => volume.update(x));
    }
  }

  let loadId = 0;
  async function loadChart() {
    const id = ++loadId;
    setStatus('Lade ' + niceName(state.symbol) + ' …');
    try {
      const rows = await api(`/api/v2/mix/market/candles?symbol=${state.symbol}&productType=${PRODUCT}&granularity=${state.tf}&limit=500`);
      if (id !== loadId) return; // inzwischen anderer Coin gewählt
      applyBars(toBars(rows), true);
      chart.timeScale().fitContent();
      setStatus('Live · aktualisiert alle 10 Sekunden');
    } catch (e) {
      if (id !== loadId) return;
      setStatus('Daten konnten nicht geladen werden (' + e.message + '). Falls das dauerhaft so ist, blockiert Bitget vermutlich Abrufe aus dem Browser – dann brauchen wir eine Weiterleitung.', true);
    }
  }
  async function refreshChart() {
    try {
      const rows = await api(`/api/v2/mix/market/candles?symbol=${state.symbol}&productType=${PRODUCT}&granularity=${state.tf}&limit=2`);
      applyBars(toBars(rows), false);
    } catch (e) { /* beim nächsten Mal erneut */ }
  }

  // ---------- Ticker (Kurs, Funding, Open Interest …) ----------
  async function loadTickers() {
    try {
      const list = await api(`/api/v2/mix/market/tickers?productType=${PRODUCT}`);
      state.tickers.clear();
      list.forEach((t) => state.tickers.set(t.symbol, t));
      renderTicker();
      renderWatch();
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
        saveWatch();
        renderWatch();
      });

      li.append(pick, del);
      ul.append(li);
    });
  }
  $('addWatch').addEventListener('click', () => {
    if (!state.watch.includes(state.symbol)) {
      state.watch.push(state.symbol);
      saveWatch();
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

  // ---------- Zeiteinheiten ----------
  $('tfs').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-tf]');
    if (!b) return;
    state.tf = b.dataset.tf;
    document.querySelectorAll('#tfs button').forEach((x) => x.classList.toggle('on', x === b));
    try { localStorage.setItem('tf', state.tf); } catch (err) { /* egal */ }
    loadChart();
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

  renderWatch();
  renderTicker();
  loadChart();
  loadTickers();
  setInterval(() => { refreshChart(); loadTickers(); }, REFRESH_MS);
}
