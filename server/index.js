// Trading Analyse – Server (Phase 5)
// Scannt rund um die Uhr alle Bitget-Futures und schickt Alarme über Telegram.
const config = require('./lib/config');
const { load } = require('./lib/state');
const scanner = require('./lib/scanner');
const bot = require('./lib/bot');
const tg = require('./lib/telegram');
const api = require('./lib/api');

load();
console.log('[start] Trading Analyse Server, Scan alle', config.scanIntervalSec, 'Sekunden');

async function loop() {
  try {
    const hits = await scanner.scan();
    await bot.notify(hits);
  } catch (e) {
    console.error('[scan] Fehler:', e.message);
  }
  setTimeout(loop, config.scanIntervalSec * 1000);
}
loop();

if (config.telegramToken) {
  tg.poll(bot.handle);
} else {
  console.warn('[telegram] Kein TELEGRAM_TOKEN in server/.env – es werden keine Alarme verschickt.');
}

api.start();
