import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { WorkBridge } from './bridge.mjs';
import { workspaceTools } from './tools.mjs';

const native = process.argv.includes('--native');
const port = Number(process.env.BASEGRAVITY_MCP_PORT ?? 7612);
const html = native ? null : readFileSync('platforms/dist/workspace.html', 'utf8');
let bridge, stopping = false;
const http = createServer({ requestTimeout: 18000, headersTimeout: 8000 }, async (req, res) => {
  const fail = status => { if (!res.headersSent) res.writeHead(status); res.end(); };
  const headers = req.headers;
  res.setHeader('Cache-Control', 'no-store');
  if (headers.host !== bridge.host) return fail(403);
  if (html && req.method === 'GET' && req.url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': "frame-ancestors 'none'; base-uri 'none'",
      'Cross-Origin-Opener-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' });
    return res.end(html.replace('<head>', '<head><meta name="bg-mcp" content="local">'));
  }
  if (html && req.method === 'GET' && req.url === '/pair' && headers['x-basegravity'] === 'Work') {
    if (headers.origin && headers.origin !== 'http://' + bridge.host) return fail(403);
    return res.end(bridge.pairing);
  }
  if (req.url !== '/mcp') return fail(404);
  if (headers.origin && headers.origin !== 'http://' + bridge.host) return fail(403);
  if (!bridge.authorized(headers.authorization)) {
    res.setHeader('WWW-Authenticate', 'Bearer realm="BaseGravity"');
    return fail(401);
  }
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return fail(405); }
  if (headers['content-type']?.split(';')[0].trim().toLowerCase() !== 'application/json') return fail(415);
  try {
    const pieces = [];
    let size = 0;
    for await (const piece of req) {
      if ((size += piece.length) > 512 * 1024) return fail(413);
      pieces.push(piece);
    }
    const data = JSON.parse(Buffer.concat(pieces).toString());
    if (!bridge.authorized(headers.authorization)) return fail(401);
    const server = workspaceTools(bridge);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.once('close', () => server.close().catch(() => {}));
    await server.connect(transport);
    await transport.handleRequest(req, res, data);
  } catch (error) { fail(error instanceof SyntaxError ? 400 : 500); }
});

function shutdown() {
  if (stopping) return;
  stopping = true;
  http.close();
  bridge?.close();
  http.closeAllConnections();
  if (native) process.stdin.pause();
}
function announce() {
  if (stopping) return;
  if (native) process.stdout.write(bridge.pairing + '\n');
  else console.log('BaseGravity  http://' + bridge.host + '/\n在 Work 底栏点 MCP 开启服务。离线窗口配对码 ' + bridge.pairing);
}

async function start() {
  http.listen(port, '127.0.0.1');
  await once(http, 'listening');
  bridge = new WorkBridge('127.0.0.1:' + http.address().port, native ? shutdown : announce);
  http.on('upgrade', (...args) => bridge.upgrade(...args));
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
  if (native) {
    // The parent owns the service. A closed pipe also covers an unexpected app exit.
    process.stdin.once('end', shutdown);
    process.stdin.resume();
    const timer = setTimeout(() => { if (!bridge.connected) shutdown(); }, 30000);
    timer.unref();
  }
  announce();
}
start().catch(error => {
  console.error(error.code === 'EADDRINUSE' ? 'BaseGravity MCP 端口已被占用。' : error.message);
  process.exitCode = 1;
})
