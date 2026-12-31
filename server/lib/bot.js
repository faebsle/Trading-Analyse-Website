// Befehle für den Telegram-Bot und das Versenden der Alarme
const config = require('./config');
const { state, save } = require('./state');
const tg = require('./telegram');
const scanner = require('./scanner');
const f = require('./format');
const bitget = require('./bitget');
const setup = require('./setup');
const journal = require('./journal');

const SITE = 'https://faebsle.github.io/Trading-Analyse-Website/';
const startedAt = Date.now();

const HELP = [
  '<b>Trading Analyse Bot</b>',
  '',
  'Ich melde mich von selbst, wenn ein Coin meine Prüfung besteht. Dann schreibe ich dir Einstieg, Stop und Ziel dazu.',
  '',
  '/coin BTC – lohnt sich der Coin gerade?',
  '/bilanz – wie gut waren meine Ideen bisher?',
  '/scan – alles Auffällige, ungeprüft',
  '/status – läuft alles?',
  '/alarm BTC 100000 – Preis-Alarm setzen',
  '/alarme – deine Preis-Alarme',
  '/loeschen 3 – Alarm Nr. 3 löschen',
  '/pause – Trade-Ideen stummschalten',
  '/weiter – Trade-Ideen wieder an',
  '',
  'Preis-Alarme kommen auch während /pause.',
].join('\n');

function symbolOf(arg) {
  if (!arg) return null;
  const s = arg.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.endsWith('USDT') ? s : s + 'USDT';
}

function coinText(m) {
  return [
    `<b>${tg.esc(f.name(m.symbol))}/USDT</b> · ${f.price(m.price)}`,
    `24h: ${f.pct(m.change24h)} · 1h: ${f.pct(m.price1h)}`,
    `Funding: ${f.pct(m.funding, 4)}`,
    `Open Interest: ${f.big(m.oi * m.price)} $ (1h ${f.pct(m.oi1h, 1)}, 4h ${f.pct(m.oi4h, 1)})`,
    `Volumen 24h: ${f.big(m.volume)} $`,
  ].join('\n');
}

// ---------- Trade-Ideen ----------
const link = () => `<a href="${SITE}">Website öffnen</a>`;
const dollar = (n) => n.toFixed(2).replace('.', ',') + ' $';

function ideaText(i) {
  const long = i.side === 'long';
  const gain = Math.abs(i.target - i.trigger) / i.trigger;
  const fee = 0.12; // 100 $ rein und raus als Market-Order
  const list = (a) => a.map((x) => '• ' + tg.esc(x)).join('\n');
  return [
    `${long ? '🟢 <b>Long' : '🔴 <b>Short'}-Idee: ${tg.esc(f.name(i.symbol))}</b> · ${f.price(i.price)}`,
    `<i>${i.name}</i>`,
    '',
    '<b>Was passiert gerade?</b>',
    i.what,
    '',
    '<b>Der Plan</b>',
    `Einstieg: erst ${long ? 'über' : 'unter'} ${f.price(i.trigger)}`,
    `Stop: ${f.price(i.stop)} (${f.pct(i.riskPct, 1).replace('+', '')} entfernt)`,
    `Ziel: ${f.price(i.target)} (${f.pct(gain, 1).replace('+', '')} Gewinn)`,
    `Bei 100 $ Position: ca. ${dollar(i.riskPct * 100 + fee)} Verlust am Stop oder ${dollar(gain * 100 - fee)} Gewinn am Ziel.`,
    '',
    '<b>Dafür</b>', list(i.pro),
    ...(i.con.length ? ['', '<b>Dagegen</b>', list(i.con)] : []),
    '',
    'Noch nicht einsteigen: Ich melde mich, sobald der Einstieg erreicht ist. Passiert das nicht in 12 Stunden, vergiss die Idee.',
    '',
    'Feste Rechenregel, keine Garantie. ' + link(),
  ].join('\n');
}

function eventText({ e, event, price }) {
  const n = tg.esc(f.name(e.symbol)), side = e.side === 'long' ? 'Long' : 'Short';
  if (event === 'aktiv') return `🔔 <b>${n} ${side}: Einstieg erreicht</b> (${f.price(price)})\n\nStop: ${f.price(e.stop)}\nZiel: ${f.price(e.target)}\n\nWenn du mitgehst: Stop direkt mit der Order setzen. ${link()}`;
  if (event === 'verpasst') return `⏭ <b>${n} ${side}</b>: Der Kurs ist am Einstieg vorbeigesprungen (${f.price(price)}). Nicht hinterherlaufen.`;
  if (event === 'ziel') return `✅ <b>${n} ${side}</b>: Ziel erreicht (${f.price(price)}).`;
  if (event === 'stop') return `❌ <b>${n} ${side}</b>: Stop erreicht (${f.price(price)}).`;
  if (event === 'zeit') return `⌛ <b>${n} ${side}</b>: Nach 48 Stunden weder Stop noch Ziel. Für die Bilanz zähle ich den Kurs von jetzt (${f.price(price)}).`;
  return null; // verfallen: keine Nachricht nötig
}

function bilanzText() {
  const s = journal.stats();
  if (!s.total) return 'Noch keine Ideen verschickt. Sobald es welche gibt, siehst du hier, was daraus geworden ist.';
  const r = (s.summeR > 0 ? '+' : '') + s.summeR.toFixed(1).replace('.', ',');
  return [
    '<b>Bilanz meiner Ideen</b>', '',
    `Verschickt: ${s.total}`,
    `✅ Ziel erreicht: ${s.ziel}`, `❌ Stop erreicht: ${s.stop}`, `⌛ Nach 48h beendet: ${s.zeit}`,
    `Ohne Einstieg: ${s.ohneEinstieg} · offen: ${s.wartet + s.aktiv}`, '',
    `Ergebnis: <b>${r} R</b> (vor Gebühren)`,
    '1 R ist der Betrag, den du pro Trade am Stop riskierst. Riskierst du immer 5 $, sind +2 R also 10 $ Gewinn.',
    ...(s.fertig < 30 ? ['', `⚠️ Erst ${s.fertig} abgeschlossene Ideen. Unter 30 kann das Ergebnis reiner Zufall sein.`] : []),
  ].join('\n');
}

async function check(m) {
  const pre = setup.tooSmall(m) || !setup.signal(m);
  const bars = pre ? null : await bitget.candles(m.symbol, '1H', 300);
  return setup.assess(m, bars, scanner.coin('BTCUSDT'));
}

async function handle(chatId, text) {
  // Nur der Besitzer darf den Bot benutzen. Der erste /start wird Besitzer.
  if (!state.chatId) {
    if (/^\/start/.test(text)) {
      state.chatId = chatId;
      save();
      await tg.send(chatId, '✅ Verbunden! Ab jetzt bekommst du hier deine Alarme.\n\n' + HELP);
    }
    return;
  }
  if (chatId !== state.chatId) return;

  const [cmd, ...args] = text.split(/\s+/);
  switch (cmd.toLowerCase().replace(/@.*$/, '')) {
    case '/start':
    case '/hilfe':
    case '/help':
      return tg.send(chatId, HELP);

    case '/status': {
      const up = Math.round((Date.now() - startedAt) / 60000);
      const last = scanner.lastScan ? Math.round((Date.now() - scanner.lastScan) / 1000) + ' Sek.' : 'noch nie';
      return tg.send(chatId, [
        '🟢 <b>Läuft</b>',
        `Seit ${up} Min. aktiv · letzter Scan vor ${last}`,
        `${scanner.latest.length} Coins im Blick · Verlauf ${scanner.historyMinutes()} Min.`,
        `Trade-Ideen: ${state.paused ? '⏸ pausiert' : 'an'}`,
        `Preis-Alarme: ${state.priceAlarms.length}`,
      ].join('\n'));
    }

    case '/scan': {
      const hits = scanner.lastHits.slice(0, 12);
      if (!hits.length) return tg.send(chatId, 'Gerade nichts Auffälliges. 👍' +
        (scanner.historyMinutes() < 60 ? '\n(Für 1h-Vergleiche braucht der Scanner erst eine Stunde Verlauf.)' : ''));
      return tg.send(chatId, '<b>Auffällig, aber ungeprüft</b> (keine Empfehlung, prüfen mit /coin NAME)\n\n' + hits.map((h) => `${h.name}: <b>${tg.esc(f.name(h.m.symbol))}</b> · 1h ${f.pct(h.m.price1h, 1)} · Funding ${f.pct(h.m.funding, 3)}`).join('\n'));
    }

    case '/coin': {
      const sym = symbolOf(args[0]);
      const m = sym && scanner.coin(sym);
      if (!m) return tg.send(chatId, 'Coin nicht gefunden. Beispiel: /coin BTC');
      let verdict;
      try {
        const res = await check(m);
        verdict = res.idea ? '✅ Besteht die Prüfung:\n\n' + ideaText(res.idea).replace(/\nNoch nicht einsteigen:[^\n]*\n/, '\nNoch nicht einsteigen, solange der Einstieg nicht erreicht ist. Diese Abfrage verfolge ich nicht weiter, setz dir dafür /alarm.\n')
          : '<b>Lohnt sich gerade?</b> Nach meinen Regeln nicht.\n' + tg.esc(res.reject);
      } catch (e) { verdict = 'Prüfung gerade nicht möglich, Bitget antwortet nicht.'; }
      return tg.send(chatId, coinText(m) + '\n\n' + verdict);
    }

    case '/bilanz':
      return tg.send(chatId, bilanzText());

    case '/alarm': {
      const sym = symbolOf(args[0]);
      const target = Number(String(args[1] || '').replace(',', '.'));
      const m = sym && scanner.coin(sym);
      if (!m || !(target > 0)) return tg.send(chatId, 'So geht’s: /alarm BTC 100000');
      const dir = target >= m.price ? 'above' : 'below';
      const a = { id: state.nextAlarmId++, symbol: sym, target, dir };
      state.priceAlarms.push(a);
      save();
      return tg.send(chatId, `⏰ Alarm Nr. ${a.id}: ${f.name(sym)} ${dir === 'above' ? 'steigt über' : 'fällt unter'} ${f.price(target)} (jetzt ${f.price(m.price)})`);
    }

    case '/alarme': {
      if (!state.priceAlarms.length) return tg.send(chatId, 'Keine Preis-Alarme. Neuer Alarm: /alarm BTC 100000');
      return tg.send(chatId, state.priceAlarms.map((a) =>
        `Nr. ${a.id}: ${f.name(a.symbol)} ${a.dir === 'above' ? '↑ über' : '↓ unter'} ${f.price(a.target)}`).join('\n'));
    }

    case '/loeschen':
    case '/löschen': {
      const id = Number(args[0]);
      const before = state.priceAlarms.length;
      state.priceAlarms = state.priceAlarms.filter((a) => a.id !== id);
      save();
      return tg.send(chatId, state.priceAlarms.length < before ? `🗑 Alarm Nr. ${id} gelöscht.` : 'Diese Nummer gibt es nicht. Liste: /alarme');
    }

    case '/pause':
      state.paused = true; save();
      return tg.send(chatId, '⏸ Trade-Ideen pausiert. Preis-Alarme kommen weiterhin. Wieder an: /weiter');

    case '/weiter':
      state.paused = false; save();
      return tg.send(chatId, '▶️ Trade-Ideen sind wieder an.');

    default:
      return tg.send(chatId, 'Den Befehl kenne ich nicht.\n\n' + HELP);
  }
}

// Nach jedem Scan: Preis-Alarme, Ergebnisse früherer Ideen und neue Ideen verschicken
async function notify() {
  if (!state.chatId) return;
  const now = Date.now();
  let changed = false;

  // 1. Preis-Alarme
  for (const a of [...state.priceAlarms]) {
    const m = scanner.coin(a.symbol);
    if (!m) continue;
    const hit = a.dir === 'above' ? m.price >= a.target : m.price <= a.target;
    if (hit) {
      await tg.send(state.chatId, `⏰ <b>Preis-Alarm Nr. ${a.id}</b>: ${tg.esc(f.name(a.symbol))} ist ${a.dir === 'above' ? 'über' : 'unter'} ${f.price(a.target)}\n\n${coinText(m)}\n\n<a href="${SITE}">Chart öffnen</a>`);
      state.priceAlarms = state.priceAlarms.filter((x) => x.id !== a.id);
      changed = true;
    }
  }

  // 2. Was ist aus früheren Ideen geworden? Nur der Einstieg klingelt, das Ergebnis kommt lautlos.
  for (const ev of journal.update((s) => (scanner.coin(s) || {}).price)) {
    changed = true;
    const t = eventText(ev);
    if (t && !state.paused) await tg.send(state.chatId, t, ev.event !== 'aktiv');
  }

  // 3. Neue Ideen: erst grob filtern, dann den Chart prüfen
  if (!state.paused) {
    const today = () => state.ideas.filter((e) => now - e.t < 24 * 3600_000).length;
    const candidates = scanner.all()
      .filter((m) => !state.cooldowns['idee:' + m.symbol] && !setup.tooSmall(m) && setup.signal(m))
      .sort((a, b) => b.volume - a.volume).slice(0, 8);
    for (const m of candidates) {
      if (today() >= config.alarmMaxPerDay) break;
      let res;
      try { res = await check(m); } catch (e) { console.error('[idee]', m.symbol, e.message); continue; }
      if (!res.idea) continue;
      state.cooldowns['idee:' + m.symbol] = now;
      journal.add(res.idea);
      changed = true;
      await tg.send(state.chatId, ideaText(res.idea));
    }
  }

  // alte Sperrzeiten aufräumen
  for (const k of Object.keys(state.cooldowns)) {
    if (now - state.cooldowns[k] > config.alarmCooldownMs) { delete state.cooldowns[k]; changed = true; }
  }
  if (changed) save();
}

module.exports = { handle, notify, ideaText };
