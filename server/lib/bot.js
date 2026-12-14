// Befehle für den Telegram-Bot und das Versenden der Alarme
const config = require('./config');
const { state, save } = require('./state');
const tg = require('./telegram');
const scanner = require('./scanner');
const f = require('./format');

const SITE = 'https://faebsle.github.io/Trading-Analyse-Website/';
const startedAt = Date.now();

const HELP = [
  '<b>Trading Analyse Bot</b>',
  '',
  '/status – läuft alles?',
  '/scan – aktuelle Auffälligkeiten',
  '/coin BTC – Kurzinfo zu einem Coin',
  '/alarm BTC 100000 – Preis-Alarm setzen',
  '/alarme – deine Preis-Alarme',
  '/loeschen 3 – Alarm Nr. 3 löschen',
  '/pause – Scanner-Alarme stummschalten',
  '/weiter – Scanner-Alarme wieder an',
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
        `Scanner-Alarme: ${state.paused ? '⏸ pausiert' : 'an'}`,
        `Preis-Alarme: ${state.priceAlarms.length}`,
      ].join('\n'));
    }

    case '/scan': {
      const hits = scanner.lastHits.slice(0, 12);
      if (!hits.length) return tg.send(chatId, 'Gerade nichts Auffälliges. 👍' +
        (scanner.historyMinutes() < 60 ? '\n(Für 1h-Vergleiche braucht der Scanner erst eine Stunde Verlauf.)' : ''));
      return tg.send(chatId, hits.map((h) => `${h.name}: <b>${tg.esc(f.name(h.m.symbol))}</b> · 1h ${f.pct(h.m.price1h, 1)} · Funding ${f.pct(h.m.funding, 3)}`).join('\n'));
    }

    case '/coin': {
      const sym = symbolOf(args[0]);
      const m = sym && scanner.coin(sym);
      if (!m) return tg.send(chatId, 'Coin nicht gefunden. Beispiel: /coin BTC');
      return tg.send(chatId, coinText(m));
    }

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
      return tg.send(chatId, '⏸ Scanner-Alarme pausiert. Preis-Alarme kommen weiterhin. Wieder an: /weiter');

    case '/weiter':
      state.paused = false; save();
      return tg.send(chatId, '▶️ Scanner-Alarme sind wieder an.');

    default:
      return tg.send(chatId, 'Den Befehl kenne ich nicht.\n\n' + HELP);
  }
}

// Nach jedem Scan: Alarme verschicken (mit Sperrzeit, damit nichts doppelt kommt)
async function notify(hits) {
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

  // 2. Scanner-Alarme
  if (!state.paused) {
    for (const h of hits) {
      const key = h.rule + ':' + h.m.symbol;
      if (state.cooldowns[key] && now - state.cooldowns[key] < config.cooldownMs) continue;
      state.cooldowns[key] = now;
      changed = true;
      await tg.send(state.chatId, `${h.name}: <b>${tg.esc(f.name(h.m.symbol))}</b>\n${tg.esc(h.why)}\n\n${coinText(h.m)}\n\n<a href="${SITE}">Chart öffnen</a>`);
    }
  }

  // alte Sperrzeiten aufräumen
  for (const k of Object.keys(state.cooldowns)) {
    if (now - state.cooldowns[k] > config.cooldownMs) { delete state.cooldowns[k]; changed = true; }
  }
  if (changed) save();
}

module.exports = { handle, notify };
