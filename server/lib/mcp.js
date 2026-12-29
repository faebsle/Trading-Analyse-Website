// Claude-Connector: MCP-Server (Streamable HTTP, ohne Sitzungen, ohne Zusatzpakete).
// Alle Werkzeuge lesen nur. Handeln, Alarme ändern oder Einstellungen lesen ist hierüber nicht möglich.
const crypto = require('crypto');
const config = require('./config');
const A = require('./analysis');

const VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const MAX_BODY = 64 * 1024;

const COIN = { type: 'string', description: 'Coin-Kürzel, z. B. BTC, ETH oder PEPE', maxLength: 30 };
const TF = { type: 'string', enum: A.TIMEFRAMES, default: '4H', description: 'Zeiteinheit der Kerzen' };

const TOOLS = [
  {
    name: 'coin_analyse', title: 'Coin analysieren',
    description: 'Aktuelle Lage eines Bitget-USDT-Futures: Kurs, Funding, Open Interest (mit 1h-/4h-Änderung), Volumen, EMA 20/50/200, RSI, MACD, Bollinger, Spanne der letzten 50 Kerzen und ein Rückblick auf ähnliche Lagen. Für einen vollständigen Blick mehrere Zeiteinheiten abrufen.',
    inputSchema: { type: 'object', properties: { coin: COIN, zeiteinheit: TF }, required: ['coin'], additionalProperties: false },
    run: (a) => A.coin(a.coin, a.zeiteinheit),
  },
  {
    name: 'kerzen', title: 'Kerzen abrufen',
    description: 'Rohe Kerzen (OHLC und Volumen) eines Bitget-USDT-Futures, älteste zuerst, z. B. um Unterstützungen, Widerstände oder Chartmuster zu suchen. Die letzte Kerze läuft noch.',
    inputSchema: {
      type: 'object',
      properties: { coin: COIN, zeiteinheit: TF, anzahl: { type: 'integer', minimum: 10, maximum: 300, default: 100 } },
      required: ['coin'], additionalProperties: false,
    },
    run: (a) => A.rawCandles(a.coin, a.zeiteinheit, a.anzahl),
  },
  {
    name: 'scanner_liste', title: 'Coins filtern',
    description: 'Durchsucht alle Bitget-USDT-Futures. Filter: squeeze (Funding negativ, Kurs im Plus), funding_negativ, funding_hoch, oi_anstieg_1h, gewinner_24h, verlierer_24h, volumen.',
    inputSchema: {
      type: 'object',
      properties: {
        filter: { type: 'string', enum: A.FILTERS },
        min_volumen_usd: { type: 'number', minimum: 0, default: 10000000, description: 'Mindest-Volumen in 24h' },
        anzahl: { type: 'integer', minimum: 1, maximum: 50, default: 15 },
      },
      required: ['filter'], additionalProperties: false,
    },
    run: (a) => A.list(a.filter, a.min_volumen_usd, a.anzahl),
  },
  {
    name: 'scanner_treffer', title: 'Aktuelle Auffälligkeiten',
    description: 'Was der Rund-um-die-Uhr-Scanner beim letzten Durchlauf gemeldet hat: Squeeze-Kandidaten, Sprünge im Open Interest, starke Kursbewegungen und überhitztes Funding.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => A.alarms(),
  },
  {
    name: 'marktueberblick', title: 'Marktüberblick',
    description: 'Gesamtmarkt: Fear & Greed, Market Cap, BTC- und ETH-Dominanz, wie viele Futures im Plus sind, dazu BTC, ETH und SOL.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => A.market(),
  },
  {
    name: 'onchain_daten', title: 'On-Chain und DeFi',
    description: 'Bitcoin-Gebühren, Difficulty, Hashrate, Transaktionen, aktive Adressen, Stablecoin-Menge und DeFi-TVL, jeweils mit 30-Tage-Änderung.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    run: () => A.onchain(),
  },
];

// Eingaben prüfen und Standardwerte ergänzen
function checkArgs(schema, input) {
  const a = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const out = {};
  for (const k of Object.keys(a)) if (!Object.hasOwn(schema.properties, k)) throw new Error(`Unbekannte Angabe: ${k}`);
  for (const [k, s] of Object.entries(schema.properties)) {
    const v = a[k] === undefined ? s.default : a[k];
    if (v === undefined) {
      if ((schema.required || []).includes(k)) throw new Error(`Angabe fehlt: ${k}`);
      continue;
    }
    if (s.type === 'string' && (typeof v !== 'string' || !v || v.length > (s.maxLength || 100))) throw new Error(`Ungültiger Wert für ${k}`);
    if (s.enum && !s.enum.includes(v)) throw new Error(`${k} muss einer dieser Werte sein: ${s.enum.join(', ')}`);
    if (s.type === 'integer' && !Number.isInteger(v)) throw new Error(`${k} muss eine ganze Zahl sein`);
    if (s.type === 'number' && !Number.isFinite(v)) throw new Error(`${k} muss eine Zahl sein`);
    if (s.minimum !== undefined && v < s.minimum) throw new Error(`${k} muss mindestens ${s.minimum} sein`);
    if (s.maximum !== undefined && v > s.maximum) throw new Error(`${k} darf höchstens ${s.maximum} sein`);
    out[k] = v;
  }
  return out;
}

const sha = (s) => crypto.createHash('sha256').update(String(s)).digest();
const same = (a, b) => crypto.timingSafeEqual(sha(a), sha(b));
function authorized(req, url) {
  if (!config.mcpKey) return false;
  const m = /^Bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  if (m && url.pathname === '/mcp') return same(m[1], config.mcpKey);
  if (config.mcpKeyInUrl && url.pathname.startsWith('/mcp/')) return same(url.pathname.slice(5), config.mcpKey);
  return false;
}

async function rpc(msg) {
  const { method, params = {} } = msg;
  if (method === 'initialize') {
    return {
      protocolVersion: VERSIONS.includes(params.protocolVersion) ? params.protocolVersion : VERSIONS[0],
      capabilities: { tools: {} },
      serverInfo: { name: 'trading-analyse', title: 'Trading Analyse', version: '1.0.0' },
      instructions: 'Live-Marktdaten aus der persönlichen Trading-Analyse-Website (Bitget-USDT-Futures, On-Chain, Stimmung). Nur lesend. Zeiten in UTC. Der Rückblick auf ähnliche Lagen ist eine einfache Statistik mit oft wenigen Treffern, keine Prognose.',
    };
  }
  if (method === 'ping') return {};
  if (method === 'tools/list') {
    return {
      tools: TOOLS.map(({ run, ...t }) => ({
        ...t, annotations: { title: t.title, readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true },
      })),
    };
  }
  if (method === 'tools/call') {
    const tool = TOOLS.find((t) => t.name === params.name);
    if (!tool) throw Object.assign(new Error('Unbekanntes Werkzeug'), { code: -32602 });
    try {
      const data = await tool.run(checkArgs(tool.inputSchema, params.arguments));
      return { content: [{ type: 'text', text: JSON.stringify({ stand: new Date().toISOString(), ...data }) }] };
    } catch (e) {
      return { isError: true, content: [{ type: 'text', text: 'Fehler: ' + e.message }] };
    }
  }
  throw Object.assign(new Error('Methode nicht unterstützt'), { code: -32601 });
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(Object.assign(new Error('zu groß'), { http: 413 })); req.resume(); req.removeAllListeners('data'); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function handle(req, res, url) {
  const send = (code, obj, headers = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers });
    res.end(obj === undefined ? '' : JSON.stringify(obj));
  };
  const fail = (code, rpcCode, message, id = null) => send(code, { jsonrpc: '2.0', id, error: { code: rpcCode, message } });
  try {
    if (!config.mcpKey) return send(404, { error: 'Connector ist nicht eingerichtet' });
    if (!authorized(req, url)) return send(401, { error: 'Schlüssel fehlt oder ist falsch' }, { 'WWW-Authenticate': 'Bearer' });
    if (req.method !== 'POST') return send(405, { error: 'nur POST' }, { Allow: 'POST' });

    let msg;
    try { msg = JSON.parse(await readBody(req)); } catch (e) {
      return e.http ? fail(e.http, -32600, 'Anfrage zu groß') : fail(400, -32700, 'Kein gültiges JSON');
    }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg) || msg.jsonrpc !== '2.0') return fail(400, -32600, 'Ungültige Anfrage');
    if (msg.id === undefined || typeof msg.method !== 'string') { res.writeHead(202); return res.end(); } // Benachrichtigung
    try {
      return send(200, { jsonrpc: '2.0', id: msg.id, result: await rpc(msg) });
    } catch (e) {
      return fail(200, e.code || -32603, e.code ? e.message : 'Interner Fehler', msg.id);
    }
  } catch (e) {
    console.error('[mcp] Fehler:', e.message);
    if (!res.headersSent) fail(500, -32603, 'Interner Fehler');
  }
}

module.exports = { handle };
