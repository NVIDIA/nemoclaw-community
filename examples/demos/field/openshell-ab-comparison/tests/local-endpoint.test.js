// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { needsLocalForward, startLocalEndpointForward } from '../server/local-endpoint.js';

test('only custom loopback endpoints need the host relay', () => {
  for (const host of ['localhost', '127.0.0.1', '[::1]']) assert.equal(needsLocalForward({ provider: 'custom', baseUrl: `http://${host}:8000/v1` }), true);
  for (const settings of [{ provider: 'openai', baseUrl: 'https://api.openai.com/v1' }, { provider: 'custom', baseUrl: 'https://model.example/v1' }, {}]) assert.equal(needsLocalForward(settings), false);
});

test('relay preserves tool requests and streaming responses, authenticates, and closes', async t => {
  const requests = [];
  const upstream = createServer(async (req, res) => {
    let body = ''; for await (const chunk of req) body += chunk;
    requests.push({ path: req.url, key: req.headers.authorization, body: JSON.parse(body) });
    if (JSON.parse(body).fail) { res.writeHead(400, { 'Content-Type': 'application/json' }).end('{"error":{"message":"tool-call-parser required"}}'); return; }
    res.writeHead(200, { 'Content-Type': 'text/event-stream' });
    res.write('data: {"choices":[]}\n\n');
    setTimeout(() => res.end('data: [DONE]\n\n'), 5);
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  t.after(() => { upstream.closeAllConnections(); upstream.close(); });
  const relay = await startLocalEndpointForward({ provider: 'custom', baseUrl: `http://127.0.0.1:${upstream.address().port}/custom/v1`, model: 'any-tool-model', apiKey: 'upstream-key' });
  t.after(() => relay.close());
  const endpoint = relay.settings.baseUrl.replace('host.docker.internal', '127.0.0.1');
  assert.notEqual(relay.settings.apiKey, 'upstream-key');
  assert.equal((await fetch(`${endpoint}/chat/completions`, { method: 'POST' })).status, 401);
  const headers = { Authorization: `Bearer ${relay.settings.apiKey}`, 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${endpoint}/models`, { headers })).status, 404);
  const body = { model: 'any-tool-model', stream: true, tools: [{ type: 'function', function: { name: 'exec' } }], tool_choice: { type: 'function', function: { name: 'exec' } } };
  const response = await fetch(`${endpoint}/chat/completions`, { method: 'POST', headers, body: JSON.stringify(body) });
  assert.equal(response.headers.get('content-type'), 'text/event-stream');
  assert.equal(await response.text(), 'data: {"choices":[]}\n\ndata: [DONE]\n\n');
  assert.deepEqual(requests[0], { path: '/custom/v1/chat/completions', key: 'Bearer upstream-key', body });
  const failed = await fetch(`${endpoint}/chat/completions`, { method: 'POST', headers, body: '{"fail":true}' });
  assert.equal(failed.status, 400);
  assert.match(await failed.text(), /tool-call-parser/);
  relay.close();
  await assert.rejects(fetch(`${endpoint}/chat/completions`, { method: 'POST', headers }));
});
