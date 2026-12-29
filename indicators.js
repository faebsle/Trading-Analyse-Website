// Indikator-Berechnungen. Jede Funktion bekommt eine Liste von Zahlen
// und gibt eine gleich lange Liste zurück (null, solange noch zu wenig Daten da sind).
const Ind = {
  sma(values, p) {
    const out = new Array(values.length).fill(null);
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
      sum += values[i];
      if (i >= p) sum -= values[i - p];
      if (i >= p - 1) out[i] = sum / p;
    }
    return out;
  },

  ema(values, p) {
    const out = new Array(values.length).fill(null);
    if (values.length < p) return out;
    const k = 2 / (p + 1);
    let prev = 0;
    for (let i = 0; i < p; i++) prev += values[i];
    prev /= p;
    out[p - 1] = prev;
    for (let i = p; i < values.length; i++) {
      prev = values[i] * k + prev * (1 - k);
      out[i] = prev;
    }
    return out;
  },

  // Bollinger-Bänder: Mitte = SMA, oben/unten = Mitte ± mult × Standardabweichung
  bollinger(values, p = 20, mult = 2) {
    const mid = Ind.sma(values, p);
    const upper = new Array(values.length).fill(null);
    const lower = new Array(values.length).fill(null);
    for (let i = p - 1; i < values.length; i++) {
      let sq = 0;
      for (let j = i - p + 1; j <= i; j++) sq += (values[j] - mid[i]) ** 2;
      const sd = Math.sqrt(sq / p);
      upper[i] = mid[i] + mult * sd;
      lower[i] = mid[i] - mult * sd;
    }
    return { mid, upper, lower };
  },

  // RSI nach Wilder (Standard 14)
  rsi(values, p = 14) {
    const out = new Array(values.length).fill(null);
    if (values.length <= p) return out;
    let gain = 0, loss = 0;
    for (let i = 1; i <= p; i++) {
      const d = values[i] - values[i - 1];
      if (d >= 0) gain += d; else loss -= d;
    }
    gain /= p; loss /= p;
    out[p] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    for (let i = p + 1; i < values.length; i++) {
      const d = values[i] - values[i - 1];
      gain = (gain * (p - 1) + Math.max(d, 0)) / p;
      loss = (loss * (p - 1) + Math.max(-d, 0)) / p;
      out[i] = loss === 0 ? 100 : 100 - 100 / (1 + gain / loss);
    }
    return out;
  },

  // MACD (12, 26, 9): Linie, Signallinie, Histogramm
  macd(values, fast = 12, slow = 26, signal = 9) {
    const ef = Ind.ema(values, fast);
    const es = Ind.ema(values, slow);
    const line = values.map((_, i) => (ef[i] !== null && es[i] !== null ? ef[i] - es[i] : null));
    const start = line.findIndex((v) => v !== null);
    const sig = new Array(values.length).fill(null);
    if (start >= 0) {
      const part = Ind.ema(line.slice(start), signal);
      part.forEach((v, i) => { sig[start + i] = v; });
    }
    const hist = line.map((v, i) => (v !== null && sig[i] !== null ? v - sig[i] : null));
    return { line, signal: sig, hist };
  },
};

// Damit auch der Server (Node.js) dieselben Formeln benutzen kann
if (typeof module !== 'undefined') module.exports = Ind;
