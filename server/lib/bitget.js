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

module.exports = { tickers };
