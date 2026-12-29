// Test des Claude-Connectors ohne Internet: Bitget und die anderen Quellen werden nachgebaut.
const os = require('os'), path = require('path'), fs = require('fs'), assert = require('assert'), http = require('http');
const KEY = 'test-schluessel-123';
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ta-mcp-'));
process.env.API_PORT = process.env.TEST_PORT || '18788';
process.env.MCP_KEY = KEY;
process.env.MCP_KEY_IN_URL = '0';

const now = Math.floor(Date.now() / 1000);
const days = (n, f) => Array.from({ length: n }, (_, i) => f(now - (n - 1 - i) * 86400, i));
let price = 100;
const candles = Array.from({ length: 500 }, (_, i) => {
  price *= 1 + Math.sin(i / 9) * 0.01;
  return [String((now - (499 - i) * 14400) * 1000), String(price), String(price * 1.01), String(price * 0.99), String(price * 1.002), String(1000 + i), '0'];
});
const T = (symbol, p, c, f, v) => ({ symbol, lastPr: String(p), change24h: String(c), fundingRate: String(f), holdingAmount: '1000', quoteVolume: String(v) });
const ROUTES = {
  'market/tickers': { code: '00000', data: [T('BTCUSDT', 90000, 0.02, 0.0001, 5e9), T('ETHUSDT', 3000, -0.03, -0.0003, 2e9), T('PEPEUSDT', 0.00001, 0.15, -0.0005, 3e8)] },
  'market/candles': { code: '00000', data: candles },
  'alternative.me': { data: days(8, (t, i) => ({ value: String(20 + i), value_classification: 'Fear' })) },
  'coingecko': { data: { total_market_cap: { usd: 3e12 }, market_cap_change_percentage_24h_usd: 1.234, market_cap_percentage: { btc: 57.12, eth: 11.2 } } },
  'fees/recommended': { fastestFee: 12, halfHourFee: 8, hourFee: 5, economyFee: 2 },
  'difficulty-adjustment': { difficultyChange: 2.41, remainingBlocks: 742 },
  'hashrate/3m': { hashrates: days(90, (t, i) => ({ timestamp: t, avgHashrate: 7e20 + i * 1e18 })) },
  'n-transactions': { values: days(90, (t, i) => ({ x: t, y: 400000 + i * 100 })) },
  'stablecoincharts': days(400, (t, i) => ({ date: String(t), totalCirculatingUSD: { peggedUSD: 1.5e11 + i * 1e8 } })),
  'historicalChainTvl': days(400, (t, i) => ({ date: t, tvl: 9e10 + i * 5e7 })),
}; // n-unique-addresses fehlt absichtlich: Ausfall einer Quelle
global.fetch = async (url) => {
  for (const k in ROUTES) if (String(url).includes(k)) return { ok: true, json: async () => ROUTES[k] };
  return { ok: false, status: 503 };
};

const scanner = require('../lib/scanner');
const config = require('../lib/config');
const PORT = Number(process.env.API_PORT);
function post(body, headers = {}, p = '/mcp', method = 'POST') {
  return new Promise((resolve, reject) => {
    const r = http.request({ host: '127.0.0.1', port: PORT, path: p, method, headers: { 'Content-Type': 'application/json', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => (d += c)); res.on('end', () => resolve({ code: res.statusCode, body: d ? JSON.parse(d) : null }));
    });
    r.on('error', reject);
    r.end(typeof body === 'string' ? body : JSON.stringify(body));
  });
}
const auth = { Authorization: 'Bearer ' + KEY };
const call = async (name, args) => {
  const r = await post({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, auth);
  return r.body.result ? { err: !!r.body.result.isError, text: r.body.result.content[0].text } : { rpc: r.body.error };
};

(async () => {
  const api = require('../lib/api').start();
  await new Promise((r) => setTimeout(r, 150));
  assert.match((await call('coin_analyse', { coin: 'BTC' })).text, /noch keine Daten/);
  await scanner.scan();
  if (process.env.KEEP) return; // nur Server laufen lassen (für den Test mit dem offiziellen Client)

  // Zugriffsschutz
  const list = { jsonrpc: '2.0', id: 1, method: 'tools/list' };
  assert.strictEqual((await post(list)).code, 401);
  assert.strictEqual((await post(list, { Authorization: 'Bearer falsch' })).code, 401);
  assert.strictEqual((await post(list, {}, '/mcp/' + KEY)).code, 401, 'Schlüssel in Adresse ist aus');
  config.mcpKeyInUrl = true;
  assert.strictEqual((await post(list, {}, '/mcp/' + KEY)).code, 200);
  assert.strictEqual((await post(list, {}, '/mcp/falsch')).code, 401);
  config.mcpKeyInUrl = false;
  config.mcpKey = '';
  assert.strictEqual((await post(list, { Authorization: 'Bearer ' })).code, 404, 'ohne Schlüssel bleibt alles zu');
  config.mcpKey = KEY;

  // Protokoll
  assert.strictEqual((await post('', auth, '/mcp', 'GET')).code, 405);
  assert.strictEqual((await post('{kaputt', auth)).code, 400);
  assert.strictEqual((await post('null', auth)).code, 400);
  assert.strictEqual((await post('"' + 'x'.repeat(70000) + '"', auth)).code, 413);
  assert.strictEqual((await post({ jsonrpc: '2.0', method: 'notifications/initialized' }, auth)).code, 202);
  assert.strictEqual((await post({ jsonrpc: '2.0', id: 1, method: 'gibtsnicht' }, auth)).body.error.code, -32601);

  // Werkzeuge
  for (const [n, a] of [['coin_analyse', { coin: 'btc', zeiteinheit: '1D' }], ['kerzen', { coin: 'ETH', anzahl: 10 }], ['scanner_liste', { filter: 'squeeze' }], ['scanner_treffer', {}], ['marktueberblick', {}], ['onchain_daten', {}]]) {
    const r = await call(n, a);
    assert.ok(!r.err, n + ': ' + r.text);
    assert.ok(!/NaN|undefined/.test(r.text), n);
    console.log('--', n, r.text.length, 'Zeichen\n  ', r.text.slice(0, 420));
  }
  assert.match((await call('onchain_daten', {})).text, /"btc_aktive_adressen_pro_tag":\{"fehler"/, 'Ausfall einer Quelle stört die anderen nicht');
  assert.deepStrictEqual(JSON.parse((await call('scanner_liste', { filter: 'squeeze' })).text).coins.map((c) => c.coin), ['PEPE']);

  // Falsche Eingaben
  for (const [n, a] of [['coin_analyse', {}], ['coin_analyse', { coin: 'GIBTSNICHT' }], ['coin_analyse', { coin: 'BTC', zeiteinheit: '5m' }], ['kerzen', { coin: 'BTC', anzahl: 9999 }], ['kerzen', { coin: 'BTC', x: 1 }], ['scanner_liste', { filter: 'constructor' }]]) {
    assert.ok((await call(n, a)).err, n + ' muss ablehnen: ' + JSON.stringify(a));
  }
  assert.strictEqual((await call('loeschen', {})).rpc.code, -32602);
  api.close();
  console.log('\nCONNECTOR-TESTS OK');
  process.exit(0);
})().catch((e) => { console.error('TEST FEHLGESCHLAGEN:', e); process.exit(1); });
