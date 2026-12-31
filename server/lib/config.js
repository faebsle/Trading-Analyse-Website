// Liest die Einstellungen aus server/.env (ohne Zusatzpakete).
const fs = require('fs');
const path = require('path');

function loadEnv(file) {
  const out = {};
  if (!fs.existsSync(file)) return out;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*?)\s*$/);
    if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
  return out;
}

const root = path.join(__dirname, '..');
const env = { ...loadEnv(path.join(root, '.env')), ...process.env };
const num = (k, d) => (env[k] !== undefined && env[k] !== '' && isFinite(Number(env[k])) ? Number(env[k]) : d);

module.exports = {
  root,
  dataDir: env.DATA_DIR || path.join(root, 'data'),
  telegramToken: env.TELEGRAM_TOKEN || '',
  telegramChatId: env.TELEGRAM_CHAT_ID || '',
  scanIntervalSec: num('SCAN_INTERVAL_SEC', 60),
  minVolume: num('MIN_VOLUME', 10_000_000),
  priceMove1h: num('PRICE_MOVE_1H', 5) / 100,
  oiSpike1h: num('OI_SPIKE_1H', 8) / 100,
  fundingHot: num('FUNDING_HOT', 0.08) / 100,
  // Telegram-Ideen: deutlich strenger als /scan (eigene Namen, damit alte .env-Werte sie nicht überschreiben)
  alarmMinVolume: num('ALARM_MIN_VOLUME', 15_000_000),
  alarmMinOi: num('ALARM_MIN_OI', 5_000_000),
  alarmMove1h: num('ALARM_MOVE_1H', 2) / 100,
  alarmOi1h: num('ALARM_OI_1H', 3) / 100,
  alarmMaxDay: num('ALARM_MAX_24H', 35) / 100,
  alarmMaxStop: num('ALARM_MAX_STOP', 8) / 100,
  alarmMinPro: num('ALARM_MIN_PRO', 2),
  alarmMaxPerDay: num('ALARM_MAX_PRO_TAG', 6),
  alarmCooldownMs: num('ALARM_COOLDOWN_H', 12) * 3600_000,
  apiHost: env.API_HOST || '127.0.0.1',
  apiPort: num('API_PORT', 8787),
  // Claude-Connector: Schlüssel wird von connector.sh erzeugt. Ohne Schlüssel bleibt der Connector aus.
  mcpKey: env.MCP_KEY || '',
  // Notlösung, falls Claude keinen Schlüssel als Header anbietet: Schlüssel in der Adresse (/mcp/<Schlüssel>)
  mcpKeyInUrl: env.MCP_KEY_IN_URL === '1',
  // nur für Tests: andere Adressen für Bitget/Telegram
  bitgetBase: env.BITGET_BASE || 'https://api.bitget.com',
  telegramBase: env.TELEGRAM_BASE || 'https://api.telegram.org',
};
