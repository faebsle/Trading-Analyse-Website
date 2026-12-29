// Kleine Schnittstelle (nur lesen) für die Website und später den Claude-Connector.
const http = require('http');
const config = require('./config');
const scanner = require('./scanner');
const mcp = require('./mcp');

const ALLOWED_ORIGIN = 'https://faebsle.github.io';

function start() {
  const server = http.createServer((req, res) => {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch (e) { res.writeHead(400); return res.end(); }
    if (url.pathname === '/mcp' || url.pathname.startsWith('/mcp/')) return mcp.handle(req, res, url);
    const send = (code, obj) => {
      res.writeHead(code, {
        'Content-Type': 'application/json; charset=utf-8',
        'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
        'Cache-Control': 'no-store',
      });
      res.end(JSON.stringify(obj));
    };
    if (req.method !== 'GET') return send(405, { error: 'nur GET' });

    if (url.pathname === '/api/health') {
      return send(200, { ok: true, lastScan: scanner.lastScan, coins: scanner.latest.length, historyMinutes: scanner.historyMinutes() });
    }
    if (url.pathname === '/api/hits') {
      return send(200, scanner.lastHits.map((h) => ({ rule: h.rule, name: h.name, why: h.why, ...h.m })));
    }
    const m = url.pathname.match(/^\/api\/coin\/([A-Za-z0-9]{1,30})$/);
    if (m) {
      const sym = m[1].toUpperCase().endsWith('USDT') ? m[1].toUpperCase() : m[1].toUpperCase() + 'USDT';
      const c = scanner.coin(sym);
      return c ? send(200, c) : send(404, { error: 'Coin nicht gefunden' });
    }
    send(404, { error: 'unbekannt' });
  });
  server.listen(config.apiPort, config.apiHost, () =>
    console.log(`[api] läuft auf http://${config.apiHost}:${config.apiPort}`));
  return server;
}

module.exports = { start };
