// Merkt sich jede verschickte Idee und prüft minütlich, was daraus geworden ist (/bilanz).
// R = Vielfaches des Risikos: Stop = −1 R, Ziel = +2 R. Gebühren und Funding sind nicht enthalten.
const { state } = require('./state');
const HOUR = 3600_000;
const WAIT_MS = 12 * HOUR;   // so lange darf der Einstieg auf sich warten lassen
const HOLD_MS = 48 * HOUR;   // danach wird zum aktuellen Kurs abgerechnet

function add(idea) {
  const e = { id: state.nextIdeaId++, t: Date.now(), status: 'wartet', symbol: idea.symbol, side: idea.side, trigger: idea.trigger, stop: idea.stop, target: idea.target };
  state.ideas.push(e);
  if (state.ideas.length > 300) state.ideas.splice(0, state.ideas.length - 300);
  return e;
}

// Liefert die Ideen, bei denen sich etwas geändert hat: [{ e, event }]
function update(priceOf) {
  const now = Date.now(), out = [];
  for (const e of state.ideas) {
    if (e.status !== 'wartet' && e.status !== 'aktiv') continue;
    const price = priceOf(e.symbol);
    if (!price) continue;
    const dir = e.side === 'long' ? 1 : -1;
    const risk = Math.abs(e.trigger - e.stop);
    const r = ((price - e.trigger) * dir) / risk;
    const set = (status, extra) => { Object.assign(e, { status, end: now }, extra); out.push({ e, event: status, price }); };
    if (e.status === 'wartet') {
      if (r >= 0.5) set('verpasst');
      else if (r >= 0 && now - e.t <= WAIT_MS) { e.status = 'aktiv'; e.start = now; out.push({ e, event: 'aktiv', price }); }
      else if (r <= -1.5 || now - e.t > WAIT_MS) set('verfallen');
    } else if (r <= -1) set('stop', { r });               // echter Kurs, kann schlechter als −1 sein
    else if (r >= 2) set('ziel', { r: 2 });
    else if (now - e.start > HOLD_MS) set('zeit', { r });
  }
  return out;
}

function stats() {
  const by = (s) => state.ideas.filter((e) => e.status === s).length;
  const done = state.ideas.filter((e) => e.r !== undefined);
  return {
    total: state.ideas.length, wartet: by('wartet'), aktiv: by('aktiv'), ziel: by('ziel'), stop: by('stop'), zeit: by('zeit'),
    ohneEinstieg: by('verfallen') + by('verpasst'), fertig: done.length, summeR: done.reduce((s, e) => s + e.r, 0),
  };
}

module.exports = { add, update, stats };
