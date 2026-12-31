// Macht aus einer Auffälligkeit eine verständliche Trade-Idee – oder sagt, warum es keine ist.
// Alles hier sind feste Rechenregeln, keine Vorhersage. Ob sie etwas taugen, zeigt /bilanz.
const config = require('./config');
const Ind = require('../../indicators.js');
const f = require('./format');

const usdOi = (m) => m.oi * m.price;
const isNum = (x) => x !== null && x !== undefined && isFinite(x);

// Durchschnittliche Schwankung einer 1h-Kerze (ATR), einfache Variante über n abgeschlossene Kerzen
function atr(bars, n = 14) {
  let sum = 0;
  for (let i = bars.length - n; i < bars.length; i++) {
    const c = bars[i - 1].close;
    sum += Math.max(bars[i].high - bars[i].low, Math.abs(bars[i].high - c), Math.abs(bars[i].low - c));
  }
  return sum / n;
}

// Schritt 1: Ist der Coin überhaupt groß genug? Liefert null (ok) oder den Ablehnungsgrund.
function tooSmall(m) {
  if (m.rwa) return 'Das ist eine Aktie oder ein Rohstoff, kein Coin. Dafür sind die Regeln nicht gemacht.';
  if (!(m.volume >= config.alarmMinVolume)) return `Zu wenig Handel (${f.big(m.volume)} $ in 24h). Schon einzelne Orders bewegen den Kurs stark.`;
  if (!(usdOi(m) >= config.alarmMinOi)) return `Zu wenig offene Positionen (${f.big(usdOi(m))} $). Der Kurs springt dann leicht hin und her.`;
  return null;
}

// Schritt 2: Passiert gerade etwas, und in welche Richtung?
function signal(m) {
  if (!isNum(m.price1h) || !isNum(m.oi1h)) return null;
  if (m.oi1h < config.alarmOi1h) return null;           // ohne neues Geld ist die Bewegung oft schnell vorbei
  if (m.price1h >= config.alarmMove1h) {
    return m.funding < -0.0001
      ? { side: 'long', name: 'Möglicher Short-Squeeze', what: 'Viele setzen auf fallende Kurse, aber der Kurs steigt. Müssen sie ihre Shorts schließen, kaufen sie zurück und treiben den Kurs weiter hoch.' }
      : { side: 'long', name: 'Anstieg mit neuem Geld', what: 'Der Kurs steigt und gleichzeitig werden neue Positionen eröffnet. Die Bewegung hat also Nachschub.' };
  }
  if (m.price1h <= -config.alarmMove1h) {
    return { side: 'short', name: 'Abverkauf mit neuem Geld', what: 'Der Kurs fällt und gleichzeitig werden neue Positionen eröffnet. Der Verkaufsdruck hat also Nachschub.' };
  }
  return null;
}

// Schritt 3: Chart prüfen (1h-Kerzen, letzte läuft noch) und Marken berechnen.
// Ergebnis: { idea } oder { reject: 'Grund' }
function assess(m, bars, btc) {
  const small = tooSmall(m);
  if (small) return { reject: small };
  const sig = signal(m);
  if (!sig) return { reject: 'Gerade passiert nichts Besonderes: keine starke Bewegung, hinter der auch neues Geld steckt.' };
  if (!bars || bars.length < 60) return { reject: 'Der Coin ist zu neu, es gibt noch zu wenig Kursverlauf.' };

  const long = sig.side === 'long';
  const dir = long ? 1 : -1;
  const done = bars.slice(0, -1);
  const closes = bars.map((b) => b.close);
  const last = bars.length - 1;
  const ema20 = Ind.ema(closes, 20)[last];
  const ema50 = Ind.ema(closes, 50)[last];
  const rsi = Ind.rsi(closes)[last];
  const a = atr(done);

  // Ausschlussgründe
  if (Math.abs(m.change24h) > config.alarmMaxDay) return { reject: `Schon ${f.pct(m.change24h, 0)} in 24 Stunden. Der größte Teil der Bewegung ist wahrscheinlich gelaufen, und die Schwankungen sind extrem.` };
  if (long ? m.price < ema50 : m.price > ema50) return { reject: `Die Bewegung läuft gegen den Trend (Kurs ${long ? 'unter' : 'über'} der EMA 50).` };
  if ((m.price - ema20) * dir > 4 * a) return { reject: 'Der Kurs ist schon zu weit gelaufen. Wer jetzt einsteigt, läuft hinterher.' };
  if (long ? rsi > 82 : rsi < 18) return { reject: `Überhitzt (RSI ${Math.round(rsi)}). Ein Rücksetzer ist sehr wahrscheinlich.` };
  if (!long && m.funding < -0.001) return { reject: 'Zu viele sind schon short. Die Gefahr eines Short-Squeeze ist hoch.' };
  if (long && m.funding > 0.001) return { reject: 'Zu viele sind schon long. Die Gefahr eines schnellen Rutschs ist hoch.' };

  // Marken: Einstieg erst, wenn das Hoch/Tief der letzten 3 Stunden bricht
  const recent = bars.slice(-3);
  const trigger = long
    ? Math.max(m.price, ...recent.map((b) => b.high)) + 0.1 * a
    : Math.min(m.price, ...recent.map((b) => b.low)) - 0.1 * a;
  const risk = 2 * a;
  const stop = trigger - dir * risk;
  const target = trigger + dir * 2 * risk;
  const riskPct = risk / trigger;
  if (riskPct > config.alarmMaxStop) return { reject: `Zu wild: Ein sinnvoller Stop läge ${f.pct(riskPct, 0).replace('+', '')} entfernt.` };
  if (riskPct < 0.006) return { reject: 'Zu wenig Bewegung: Gebühren würden zu viel vom Gewinn auffressen.' };

  // Dafür / Dagegen
  const pro = [], con = [];
  const ema200 = Ind.ema(closes, 200)[last];
  if (isNum(ema200)) ((long ? m.price > ema200 : m.price < ema200) ? pro : con).push(`Übergeordneter Trend zeigt ${(m.price > ema200) ? 'nach oben' : 'nach unten'}`);
  if (m.oi1h >= 2 * config.alarmOi1h) pro.push(`Viel neues Geld (Open Interest ${f.pct(m.oi1h, 1)} in 1h)`);
  const avgVol = done.slice(-21, -1).reduce((s, b) => s + b.vol, 0) / 20;
  const volX = Math.max(done[done.length - 1].vol, bars[last].vol) / avgVol;
  if (volX >= 1.5) pro.push('Deutlich mehr Handel als üblich'); else con.push('Handelsvolumen ist nicht erhöht');
  if (long && m.funding < -0.0001) pro.push('Longs bekommen gerade Funding gezahlt');
  if (long && m.funding > 0.0003) con.push('Longs zahlen erhöhtes Funding');
  if (!long && m.funding > 0.0003) pro.push('Viele Longs, die bei fallendem Kurs verkaufen müssten');
  if (!long && m.funding < -0.0001) con.push('Shorts zahlen gerade Funding');
  if (btc && m.symbol !== 'BTCUSDT' && isNum(btc.price1h)) {
    const b = btc.price1h * dir;
    if (b > 0.003) pro.push(`Bitcoin läuft in dieselbe Richtung (${f.pct(btc.price1h, 1)} in 1h)`);
    if (b < -0.003) con.push(`Bitcoin läuft dagegen (${f.pct(btc.price1h, 1)} in 1h)`);
  }
  if (long ? rsi > 72 : rsi < 28) con.push(`Schon recht ${long ? 'heiß' : 'ausverkauft'} (RSI ${Math.round(rsi)})`);

  if (pro.length < config.alarmMinPro || pro.length <= con.length) {
    return { reject: `Zu wenig spricht dafür.${con.length ? ' Dagegen: ' + con.join('; ') + '.' : ''}` };
  }
  return { idea: { symbol: m.symbol, side: sig.side, name: sig.name, what: sig.what, price: m.price, trigger, stop, target, riskPct, pro, con } };
}

module.exports = { assess, tooSmall, signal };
