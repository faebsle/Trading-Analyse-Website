// Öffentliche Bitget-Daten (kein Schlüssel nötig)
const config = require('./config');

async function tickers() {
  const res = await fetch(`${config.bitgetBase}/api/v2/mix/market/tickers?productType=USDT-FUTURES`, {
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error('Bitget HTTP ' + res.status);
  const json = await res.json();
  if (json.code !== '00000') throw new Error('Bitget: ' + json.msg);
  return json.data.map((t) => ({
    symbol: t.symbol,
    price: Number(t.lastPr),
    change24h: Number(t.change24h),
    funding: Number(t.fundingRate),
    oi: Number(t.holdingAmount),          // Open Interest in Coins
    volume: Number(t.quoteVolume || t.usdtVolume),
  }));
}

// Kerzen: [{time (Sekunden), open, high, low, close, vol}], älteste zuerst
async function candles(symbol, tf, limit) {
  const q = new URLSearchParams({ symbol, productType: 'USDT-FUTURES', granularity: tf, limit: String(limit) });
  const res = await fetch(`${config.bitgetBase}/api/v2/mix/market/candles?${q}`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error('Bitget HTTP ' + res.status);
  const json = await res.json();
  if (json.code !== '00000') throw new Error('Bitget: ' + json.msg);
  return json.data
    .map((r) => ({ time: Math.floor(Number(r[0]) / 1000), open: +r[1], high: +r[2], low: +r[3], close: +r[4], vol: +r[5] }))
    .sort((a, b) => a.time - b.time);
}

// Symbole, die keine Coins sind (Aktien, Rohstoffe): Bitget markiert sie mit isRwa
async function rwaSymbols() {
  const res = await fetch(`${config.bitgetBase}/api/v2/mix/market/contracts?productType=USDT-FUTURES`, { signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error('Bitget HTTP ' + res.status);
  const json = await res.json();
  if (json.code !== '00000') throw new Error('Bitget: ' + json.msg);
  return new Set(json.data.filter((c) => c.isRwa === 'YES').map((c) => c.symbol));
}

module.exports = { tickers, candles, rwaSymbols };
