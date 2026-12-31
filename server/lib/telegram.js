// Telegram-Bot: Nachrichten senden und Befehle empfangen (Long Polling)
const config = require('./config');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function call(method, body, timeoutMs = 20_000) {
  const res = await fetch(`${config.telegramBase}/bot${config.telegramToken}/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body || {}),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const json = await res.json();
  if (!json.ok) throw new Error('Telegram: ' + (json.description || res.status));
  return json.result;
}

function send(chatId, html, silent = false) {
  if (!chatId) return Promise.resolve();
  return call('sendMessage', { chat_id: chatId, text: html, parse_mode: 'HTML', disable_web_page_preview: true, disable_notification: silent })
    .catch((e) => console.error('[telegram] Senden fehlgeschlagen:', e.message));
}

// Holt neue Nachrichten und ruft für jede onMessage(chatId, text) auf.
async function poll(onMessage) {
  let offset = 0;
  for (;;) {
    try {
      const updates = await call('getUpdates', { offset, timeout: 50, allowed_updates: ['message'] }, 65_000);
      for (const u of updates) {
        offset = u.update_id + 1;
        const m = u.message;
        if (m && m.text) await onMessage(String(m.chat.id), m.text.trim());
      }
    } catch (e) {
      console.error('[telegram] Abruf fehlgeschlagen:', e.message);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

module.exports = { send, poll, esc };
