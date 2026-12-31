// Speichert Preis-Alarme, Chat-ID usw. dauerhaft in server/data/state.json
const fs = require('fs');
const path = require('path');
const config = require('./config');

const file = path.join(config.dataDir, 'state.json');
const state = { chatId: '', priceAlarms: [], cooldowns: {}, paused: false, nextAlarmId: 1, ideas: [], nextIdeaId: 1 };

function load() {
  try {
    Object.assign(state, JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (e) { /* erste Ausführung: noch keine Datei */ }
  if (config.telegramChatId) state.chatId = String(config.telegramChatId);
}
function save() {
  fs.mkdirSync(config.dataDir, { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2));
  fs.renameSync(tmp, file);
}

module.exports = { state, load, save };
