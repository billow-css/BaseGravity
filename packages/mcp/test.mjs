import assert from 'node:assert/strict';
import { test } from 'node:test';
import { once } from 'node:events';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import WebSocket from 'ws';

async function host(t) {
  const child = spawn(process.execPath, [fileURLToPath(new URL('server.mjs', import.meta.url)), '--native'],
    { env: { ...process.env, BASEGRAVITY_MCP_PORT: '0' }, stdio: ['pipe', 'pipe', 'inherit'] });
  t.after(() => { if (child.exitCode === null) child.kill(); });
  const line = await Promise.race([once(child.stdout, 'data'), once(child, 'exit')]);
  assert(Buffer.isBuffer(line[0]), 'MCP service failed to launch');
  const [port, key] = line[0].toString().trim().split(':');
  const addr = '127.0.0.1:' + port;
  const url = new URL('http://' + addr + '/mcp');
  const attach = (origin='null', code=key) =>
    new WebSocket('ws://' + addr + '/workspace', 'bg.' + code, { origin });
  return { child, url, attach };
}

test('Local endpoint rejects foreign origins, incorrect pairing and untrusted MCP clients', { timeout: 10000 }, async t => {
  const { child, url, attach } = await host(t);
  assert.equal((await fetch(url)).status, 401);
  assert.equal((await fetch(new URL('/', url))).status, 404);
  await once(attach('https://example.org'), 'error');
  await once(attach('null', 'wrong'), 'error');
  const page = attach();
  const { token } = JSON.parse((await once(page, 'message'))[0]);
  await once(attach(), 'error');
  const headers = { Authorization: 'Bearer ' + token };
  assert.equal((await fetch(url, { headers: { ...headers, Origin: 'https://example.org' } })).status, 403);
  assert.equal((await fetch(url, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
  assert.equal((await fetch(url, { headers, method: 'POST', body: 'invalid' })).status, 415);
  const exited = once(child, 'exit');
  page.close();
  assert.equal((await exited)[0], 0);
});

test('Streamable HTTP lists workspace tools and validates, relays and returns real MCP messages', { timeout: 10000 }, async t => {
  const { child, url, attach } = await host(t);
  const page = attach();
  const { token } = JSON.parse((await once(page, 'message'))[0]);
  const client = new Client({ name: 'test', version: '1.0' });
  t.after(() => client.close());
  await client.connect(new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { Authorization: 'Bearer ' + token } }
  }));
  const tools = (await client.listTools()).tools;
  assert.equal(tools.length, 14);
  assert.equal(tools.find(t => t.name === 'scene_read').annotations.readOnlyHint, true);
  assert.equal(tools.find(t => t.name === 'expression_list').annotations.readOnlyHint, true);
  assert.equal(tools.find(t => t.name === 'expression_preview').annotations.readOnlyHint, false);
  assert.equal(tools.find(t => t.name === 'script_write').annotations.destructiveHint, true);
  const calls = [];
  page.on('message', data => {
    const { id, tool, args } = JSON.parse(data);
    calls.push({ tool, args });
    const reply = tool === 'scene_read' ? { id, result: { actors: [] } } : { id, error: 'read only' };
    page.send(JSON.stringify(reply));
  });
  const request = (name, args={}) => client.callTool({ name, arguments: args });
  assert.equal((await request('simulation', { action: 'step', steps: 121 })).isError, true);
  assert.equal((await request('script_write', { file:'test.js',source:'x'.repeat(65537) })).isError, true);
  assert.equal((await request('expression_list', { offset: -1 })).isError, true);
  assert.equal((await request('expression_list', { limit: 101 })).isError, true);
  for (const args of [{ id: -1, intensity: 20 }, { id: 0 }, { id: 0, intensity: 1.5 }, { id: 0, intensity: 101 }]) {
    assert.equal((await request('expression_preview', args)).isError, true);
  }
  assert.equal(calls.length, 0);
  assert.deepEqual(JSON.parse((await request('scene_read')).content[0].text), { actors: [] });
  const denied = await request('script_write', { file: 'test.js', source: '' });
  assert.equal(denied.isError, true);
  assert.equal(denied.content[0].text, 'read only');
  assert.equal(calls[1].args.replace, false);
  assert.equal(calls[1].args.save, false);
  await request('expression_list');
  assert.deepEqual(calls[2].args, { offset: 0, limit: 50 });
  const preview = await request('expression_preview', { id: 0, intensity: 0 });
  assert.equal(preview.isError, true);
  assert.deepEqual(calls[3], { tool: 'expression_preview', args: { id: 0, intensity: 0 } });
  const exited = once(child, 'exit');
  child.stdin.end();
  assert.equal((await exited)[0], 0);
});
