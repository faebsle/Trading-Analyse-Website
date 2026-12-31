// Phase 4: On-Chain & DeFi
// Quellen (alle kostenlos, ohne Schlüssel): mempool.space, Coin Metrics, DefiLlama
const OnChain = (() => {
  const REFRESH_MS = 300000; // alle 5 Minuten
  const $ = (id) => document.getElementById(id);
  let started = false;
  const charts = {};

  // ---------- Hilfsfunktionen ----------
  const de = (n, d = 1) => Number(n).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
  function big(n) {
    n = Number(n);
    if (!isFinite(n)) return '–';
    if (n >= 1e12) return de(n / 1e12, 2) + ' Bio.';
    if (n >= 1e9) return de(n / 1e9, 1) + ' Mrd.';
    if (n >= 1e6) return de(n / 1e6, 1) + ' Mio.';
    if (n >= 1e3) return de(n / 1e3, 0) + ' Tsd.';
    return de(n, 0);
  }
  function chg(a, b) { // Veränderung von b nach a
    if (!b) return null;
    return a / b - 1;
  }
  function setChg(id, x) {
    const el = $(id);
    if (x === null || !isFinite(x)) { el.textContent = ''; return; }
    el.textContent = (x >= 0 ? '+' : '') + de(x * 100, 1) + ' % in 30 Tagen';
    el.className = 'oc-chg ' + (x >= 0 ? 'up' : 'down');
  }
  function fail(id) { $(id).textContent = 'Quelle gerade nicht erreichbar'; }
  async function get(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  }
  // Wert von vor ~30 Tagen aus einer Zeitreihe [{time, value}] (time in Sekunden)
  function ago30(points) {
    if (!points.length) return null;
    const target = points[points.length - 1].time - 30 * 86400;
    let best = null;
    for (const p of points) { if (p.time <= target) best = p; else break; }
    return best ? best.value : null;
  }

  function lineChart(id, color) {
    const c = LightweightCharts.createChart($(id), {
      autoSize: true,
      layout: { background: { color: '#161B22' }, textColor: '#9AA4B2', fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { vertLines: { visible: false }, horzLines: { color: '#1F2630' } },
      rightPriceScale: { borderVisible: false },
      timeScale: { borderVisible: false },
      handleScroll: false, handleScale: false,
      localization: { locale: 'de-DE', priceFormatter: (v) => big(v) },
    });
    const s = c.addAreaSeries({
      lineColor: color, topColor: color + '55', bottomColor: color + '05', lineWidth: 2,
      priceLineVisible: false, lastValueVisible: false,
    });
    return { c, s };
  }
  function draw(key, points) {
    const ch = charts[key];
    // gleiche Tage zusammenfassen und sortieren (Chart braucht aufsteigende, eindeutige Zeiten)
    const map = new Map();
    points.forEach((p) => { if (isFinite(p.value)) map.set(Math.floor(p.time / 86400) * 86400, p.value); });
    const data = [...map.entries()].sort((a, b) => a[0] - b[0]).map(([time, value]) => ({ time, value }));
    ch.s.setData(data);
    ch.c.timeScale().fitContent();
    return data;
  }

  // ---------- Bitcoin-Netzwerk (mempool.space) ----------
  async function loadFees() {
    try {
      const [f, m] = await Promise.all([
        get('https://mempool.space/api/v1/fees/recommended'),
        get('https://mempool.space/api/mempool'),
      ]);
      $('feeFast').textContent = f.fastestFee;
      $('feeHalf').textContent = f.halfHourFee;
      $('feeHour').textContent = f.hourFee;
      $('feeEco').textContent = f.economyFee;
      $('mempoolInfo').textContent = big(m.count) + ' wartende Transaktionen · ' + de(m.vsize / 1e6, 1) + ' MvB im Mempool';
    } catch (e) { fail('mempoolInfo'); }
  }
  async function loadDifficulty() {
    try {
      const d = await get('https://mempool.space/api/v1/difficulty-adjustment');
      $('diffProg').style.width = Math.min(100, d.progressPercent) + '%';
      $('diffProgTxt').textContent = de(d.progressPercent, 1) + ' % der Periode';
      const c = d.difficultyChange;
      const el = $('diffChange');
      el.textContent = (c >= 0 ? '+' : '') + de(c, 2) + ' %';
      el.className = 'oc-val ' + (c >= 0 ? 'up' : 'down');
      const date = new Date(d.estimatedRetargetDate);
      $('diffInfo').textContent = 'noch ' + big(d.remainingBlocks) + ' Blöcke · voraussichtlich am ' +
        date.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' });
    } catch (e) { fail('diffInfo'); }
  }
  async function loadHashrate() {
    try {
      const h = await get('https://mempool.space/api/v1/mining/hashrate/3m');
      const pts = h.hashrates.map((x) => ({ time: x.timestamp, value: x.avgHashrate / 1e18 }));
      const data = draw('hash', pts);
      $('hashVal').textContent = de(h.currentHashrate / 1e18, 0) + ' EH/s';
      const last = data[data.length - 1];
      setChg('hashChg', last ? chg(last.value, ago30(data)) : null);
    } catch (e) { fail('hashChg'); }
  }

  // ---------- Bitcoin-Aktivität (Coin Metrics, Ersatz: blockchain.com) ----------
  const ACTIVITY = [
    { metric: 'TxCnt', bc: 'n-transactions', key: 'tx' },
    { metric: 'AdrActCnt', bc: 'n-unique-addresses', key: 'addr' },
  ];
  function showActivity(key, points, source) {
    const data = draw(key, points);
    const last = data[data.length - 1];
    if (!last) throw new Error('keine Werte');
    $(key + 'Val').textContent = big(last.value);
    setChg(key + 'Chg', chg(last.value, ago30(data)));
    $(key + 'Src').textContent = 'Stand ' + new Date(last.time * 1000).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'UTC' }) + ' · Quelle: ' + source;
  }
  async function loadActivity() {
    let cm = null;
    try {
      const start = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
      cm = (await get(`https://community-api.coinmetrics.io/v4/timeseries/asset-metrics?assets=btc&metrics=TxCnt,AdrActCnt&frequency=1d&page_size=1000&start_time=${start}`)).data;
    } catch (e) { /* dann Ersatzquelle */ }
    for (const a of ACTIVITY) {
      try {
        if (!cm) throw new Error('Coin Metrics nicht erreichbar');
        showActivity(a.key, cm.filter((d) => d[a.metric] !== undefined).map((d) => ({ time: Date.parse(d.time.slice(0, 10)) / 1000, value: Number(d[a.metric]) })), 'Coin Metrics');
      } catch (e) {
        try {
          const j = await get(`https://api.blockchain.info/charts/${a.bc}?timespan=1year&format=json&cors=true`);
          showActivity(a.key, j.values.map((v) => ({ time: v.x, value: v.y })), 'blockchain.com (Ersatz, oft veraltet)');
        } catch (e2) { fail(a.key + 'Chg'); }
      }
    }
  }

  // ---------- DeFi & Stablecoins (DefiLlama) ----------
  async function loadStables() {
    try {
      const j = await get('https://stablecoins.llama.fi/stablecoincharts/all');
      const yearAgo = Date.now() / 1000 - 366 * 86400;
      const pts = j.map((x) => ({ time: Number(x.date), value: Number(x.totalCirculatingUSD && x.totalCirculatingUSD.peggedUSD) }))
        .filter((p) => p.time >= yearAgo);
      const data = draw('stables', pts);
      const last = data[data.length - 1];
      $('stableVal').textContent = last ? big(last.value) + ' $' : '–';
      setChg('stableChg', last ? chg(last.value, ago30(data)) : null);
    } catch (e) { fail('stableChg'); }
  }
  async function loadTvl() {
    try {
      const [hist, chains] = await Promise.all([
        get('https://api.llama.fi/v2/historicalChainTvl'),
        get('https://api.llama.fi/v2/chains'),
      ]);
      const yearAgo = Date.now() / 1000 - 366 * 86400;
      const data = draw('tvl', hist.filter((x) => x.date >= yearAgo).map((x) => ({ time: x.date, value: x.tvl })));
      const last = data[data.length - 1];
      $('tvlVal').textContent = last ? big(last.value) + ' $' : '–';
      setChg('tvlChg', last ? chg(last.value, ago30(data)) : null);
      const total = chains.reduce((a, c) => a + (Number(c.tvl) || 0), 0);
      const ul = $('tvlChains');
      ul.textContent = '';
      chains.filter((c) => Number(c.tvl) > 0).sort((a, b) => b.tvl - a.tvl).slice(0, 6).forEach((c) => {
        const li = document.createElement('li');
        const n = document.createElement('span');
        n.textContent = c.name;
        const bar = document.createElement('span');
        bar.className = 'oc-bar';
        const fill = document.createElement('i');
        fill.style.width = (total ? (c.tvl / total) * 100 : 0) + '%';
        bar.append(fill);
        const v = document.createElement('span');
        v.className = 'r';
        v.textContent = big(c.tvl) + ' $';
        li.append(n, bar, v);
        ul.append(li);
      });
    } catch (e) { fail('tvlChg'); }
  }

  function loadAll() {
    loadFees();
    loadDifficulty();
    loadHashrate();
    loadActivity();
    loadStables();
    loadTvl();
  }

  function show() {
    if (started) return;
    started = true;
    charts.hash = lineChart('hashChart', '#E3B341');
    charts.tx = lineChart('txChart', '#58A6FF');
    charts.addr = lineChart('addrChart', '#BC8CFF');
    charts.stables = lineChart('stableChart', '#3FB950');
    charts.tvl = lineChart('tvlChart', '#58A6FF');
    loadAll();
    setInterval(() => { if (!$('onchainView').hidden) loadAll(); }, REFRESH_MS);
  }

  return { show };
})();
