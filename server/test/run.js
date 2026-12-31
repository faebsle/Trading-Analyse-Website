// Test ohne Internet: Bitget und Telegram werden nachgebaut, die Uhr wird vorgespult.
const os = require('os');
const path = require('path');
const fs = require('fs');
const assert = require('assert');

process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-test-'));
process.env.TELEGRAM_TOKEN = 'TEST';
process.env.API_PORT = '18787';

// --- Uhr vorspulen ---
let offset = 0;
const realNow = Date.now;
Date.now = () => realNow() + offset;

// --- Nachgebaute APIs ---
let market = {};
let candles = {};
// 299 ruhige Kerzen mit leichtem Trend, dann eine Kerze bis zum aktuellen Kurs
function chart(price, move, dir) {
  const out = []; const base = price / (1 + move);
  for (let i = 0; i < 300; i++) {
    const c = i === 299 ? price : base * (1 - dir * (299 - i) * 0.0003 + (i % 2 ? 0.002 : -0.002));
    const o = i === 299 ? base : c * (i % 2 ? 0.997 : 1.003);
    out.push([i * 3600_000, o, Math.max(o, c) * 1.002, Math.min(o, c) * 0.998, c, i >= 298 ? 3000 : 1000]);
  }
  return out;
}
const sent = [];
global.fetch = async (url, opts) => {
  if (url.includes('/contracts')) {
    return { ok: true, json: async () => ({ code: '00000', data: [{ symbol: 'NVDAUSDT', isRwa: 'YES' }, { symbol: 'BTCUSDT', isRwa: 'NO' }] }) };
  }
  if (url.includes('/candles')) {
    const sym = new URL(url).searchParams.get('symbol');
    return { ok: true, json: async () => ({ code: '00000', data: (candles[sym] || []).map((b) => b.map(String)) }) };
  }
  if (url.includes('bitget')) {
    const data = Object.entries(market).map(([symbol, t]) => ({
      symbol, lastPr: String(t.p), change24h: String(t.c || 0), fundingRate: String(t.f || 0.0001),
      holdingAmount: String(t.oi), quoteVolume: String(t.v || 5e8),
    }));
    return { ok: true, json: async () => ({ code: '00000', data }) };
  }
  if (url.includes('telegram') || url.includes('/botTEST/')) {
    const body = JSON.parse(opts.body);
    if (url.endsWith('/sendMessage')) sent.push(body);
    return { ok: true, status: 200, json: async () => ({ ok: true, result: [] }) };
  }
  throw new Error('unerwartete URL ' + url);
};

const { load, state } = require('../lib/state');
const scanner = require('../lib/scanner');
const bot = require('../lib/bot');

(async () => {
  load();
  const ME = '111', STRANGER = '999';

  // 1. Erster Scan
  market = { BTCUSDT: { p: 90000, oi: 50000 }, PEPEUSDT: { p: 0.00001, oi: 1e12, f: -0.0005 }, TINYUSDT: { p: 1, oi: 1e6, v: 1000 } };
  let hits = await scanner.scan();
  assert.strictEqual(hits.length, 0, 'ohne Verlauf keine 1h-Treffer');

  // 2. Fremde dürfen nichts, Besitzer wird per /start gesetzt
  await bot.handle(STRANGER, '/status');
  assert.strictEqual(sent.length, 0);
  await bot.handle(ME, '/start');
  assert.strictEqual(state.chatId, ME);
  await bot.handle(STRANGER, '/start');
  assert.strictEqual(state.chatId, ME, 'zweiter /start übernimmt nicht');
  sent.length = 0;

  // 3. Preis-Alarm setzen
  await bot.handle(ME, '/alarm btc 100000');
  assert.match(sent.pop().text, /steigt über 100\.000,00/);

  // 4. 65 Minuten später: PEPE explodiert, BTC über 100k, TINY zu wenig Volumen
  offset = 65 * 60_000;
  market = { BTCUSDT: { p: 101000, oi: 50500 }, PEPEUSDT: { p: 0.0000108, oi: 1.12e12, f: -0.0005 }, TINYUSDT: { p: 2, oi: 5e6, v: 1000 } };
  hits = await scanner.scan();
  const rules = hits.map((h) => h.rule + ':' + h.m.symbol).sort();
  console.log('Treffer:', rules.join(', '));
  assert.ok(rules.includes('squeeze:PEPEUSDT') && rules.includes('oiSpike:PEPEUSDT') && rules.includes('priceMove:PEPEUSDT'));
  assert.ok(!rules.some((r) => r.includes('TINY')), 'kleine Coins werden ignoriert');

  await bot.notify();
  const texts = sent.map((m) => m.text);
  console.log('Gesendet:', texts.length, 'Nachrichten');
  assert.ok(texts.some((t) => t.includes('Preis-Alarm Nr. 1')), 'Preis-Alarm kam');
  assert.strictEqual(state.priceAlarms.length, 0, 'Preis-Alarm danach gelöscht');
  assert.ok(!texts.some((t) => t.includes('Idee')), 'ohne genug Kerzen keine Idee');
  const before = sent.length;
  await scanner.scan(); await bot.notify();
  assert.strictEqual(sent.length, before, 'keine doppelten Alarme in der Sperrzeit');

  // 5. Pause
  await bot.handle(ME, '/pause');
  offset += 5 * 3600_000;
  market.ETHUSDT = { p: 3000, oi: 1000 };
  await scanner.scan();
  offset += 3600_000;
  market.ETHUSDT = { p: 3600, oi: 2000 };
  sent.length = 0;
  await scanner.scan(); await bot.notify();
  assert.strictEqual(sent.length, 0, 'pausiert: keine Scanner-Alarme');
  await bot.handle(ME, '/weiter');

  // 6. Weitere Befehle
  sent.length = 0;
  for (const c of ['/status', '/scan', '/coin pepe', '/coin XYZ', '/alarm', '/alarm eth 3000', '/alarme', '/loeschen 2', '/loeschen 99', '/quatsch']) {
    await bot.handle(ME, c);
  }
  sent.forEach((m, i) => console.log('---', i, '\n' + m.text));

  // 6b. Trade-Ideen
  state.cooldowns = {}; state.ideas = [];
  const base = { SOLUSDT: { p: 100, oi: 1e6 }, SHRTUSDT: { p: 100, oi: 1e6 }, NVDAUSDT: { p: 100, oi: 1e6 }, JUNKUSDT: { p: 100, oi: 9000 }, PUMPUSDT: { p: 100, oi: 1e6 } };
  offset += 6 * 3600_000; market = { BTCUSDT: { p: 90000, oi: 5e4 }, ...base }; await scanner.scan();
  offset += 65 * 60_000;
  market = { BTCUSDT: { p: 90900, oi: 5e4 }, SOLUSDT: { p: 102.5, oi: 1.08e6, c: 0.05 }, SHRTUSDT: { p: 97.5, oi: 1.08e6, c: -0.05, f: 0.0005 },
    NVDAUSDT: { p: 103, oi: 1.1e6 }, JUNKUSDT: { p: 103, oi: 9900 }, PUMPUSDT: { p: 103, oi: 1.1e6, c: 0.9 } };
  candles = { SOLUSDT: chart(102.5, 0.025, 1), SHRTUSDT: chart(97.5, -0.025, -1), NVDAUSDT: chart(103, 0.03, 1), JUNKUSDT: chart(103, 0.03, 1), PUMPUSDT: chart(103, 0.03, 1) };
  sent.length = 0;
  await scanner.scan(); await bot.notify();
  const ideas = sent.map((m) => m.text);
  ideas.forEach((x) => console.log('=== IDEE\n' + x));
  assert.strictEqual(ideas.length, 2, 'nur SOL (long) und SHRT (short), nicht Aktie/klein/schon gelaufen');
  const L = state.ideas.find((i) => i.symbol === 'SOLUSDT'), S = state.ideas.find((i) => i.symbol === 'SHRTUSDT');
  assert.ok(L.side === 'long' && L.stop < L.trigger && L.trigger < L.target && L.trigger > 102.5);
  assert.ok(S.side === 'short' && S.stop > S.trigger && S.trigger > S.target && S.trigger < 97.5);
  sent.length = 0;
  await scanner.scan(); await bot.notify();
  assert.strictEqual(sent.length, 0, 'gleiche Idee kommt nicht doppelt');
  const step = async (sol, shrt) => { offset += 60_000; market.SOLUSDT.p = sol; market.SHRTUSDT.p = shrt; sent.length = 0; await scanner.scan(); await bot.notify(); return sent.map((m) => m.text).join('\n'); };
  assert.match(await step(L.trigger * 1.0001, 97.5), /Einstieg erreicht/);
  assert.match(await step(L.target * 1.001, S.trigger * 0.9999), /Ziel erreicht[^]*Einstieg erreicht/);
  assert.strictEqual(sent[0].disable_notification, true, 'Ergebnis kommt lautlos');
  assert.match(await step(L.target, S.stop * 1.001), /Stop erreicht/);
  sent.length = 0; await bot.handle(ME, '/bilanz'); console.log(sent[0].text);
  assert.match(sent[0].text, /Ziel erreicht: 1[^]*Stop erreicht: 1[^]*\+(0,9|1,0) R/);
  sent.length = 0;
  for (const c of ['junk', 'nvda', 'pump', 'btc']) await bot.handle(ME, '/coin ' + c);
  sent.forEach((m) => console.log('---\n' + m.text));
  assert.ok(sent.every((m) => m.text.includes('Lohnt sich gerade?')));

  // 7. Schnittstelle
  const api = require('../lib/api').start();
  await new Promise((r) => setTimeout(r, 200));
  const http = require('http');
  const get = (p) => new Promise((res) => http.get('http://127.0.0.1:18787' + p, (r) => {
    let d = ''; r.on('data', (c) => (d += c)); r.on('end', () => res({ code: r.statusCode, body: JSON.parse(d), cors: r.headers['access-control-allow-origin'] }));
  }));
  const h = await get('/api/health');
  const c = await get('/api/coin/btc');
  const n = await get('/api/coin/nope');
  console.log('API:', h.code, h.body, '| coin', c.code, c.body.symbol, '| fehlt', n.code, '| CORS', h.cors);
  assert.strictEqual(c.body.symbol, 'BTCUSDT');
  api.close();
  console.log('\nALLE TESTS OK');
  process.exit(0);
})().catch((e) => { console.error('TEST FEHLGESCHLAGEN:', e); process.exit(1); });
