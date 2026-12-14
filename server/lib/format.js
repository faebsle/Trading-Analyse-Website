// Zahlen schön auf Deutsch formatieren
const de = (n, d) => Number(n).toLocaleString('de-DE', { minimumFractionDigits: d, maximumFractionDigits: d });
function price(p) {
  p = Number(p);
  if (!isFinite(p)) return '–';
  return de(p, p >= 1000 ? 2 : p >= 1 ? 4 : p >= 0.01 ? 5 : 8);
}
function pct(x, d = 2) {
  if (x === null || x === undefined || !isFinite(x)) return '–';
  return (x > 0 ? '+' : '') + de(x * 100, d) + ' %';
}
function big(n) {
  n = Number(n);
  if (!isFinite(n)) return '–';
  if (n >= 1e9) return de(n / 1e9, 2) + ' Mrd.';
  if (n >= 1e6) return de(n / 1e6, 1) + ' Mio.';
  if (n >= 1e3) return de(n / 1e3, 0) + ' Tsd.';
  return de(n, 0);
}
const name = (sym) => sym.replace(/USDT$/, '');
module.exports = { price, pct, big, name };
