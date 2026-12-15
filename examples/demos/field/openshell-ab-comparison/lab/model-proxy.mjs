// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Runs in a separate container. Agent containers receive only a revocable lab token.
import { requireDemoTool } from './demo-contract.mjs';
import { modelProgress } from './model-progress.mjs';
import { chatToolOptions, modelEndpointError } from './provider-compat.mjs';
import { createServer } from 'node:http';
import { createServer as createTcpServer } from 'node:net';
import { readFileSync, appendFileSync } from 'node:fs';
import { createScopeStack, withScopeStack, withScope, ScopeType, llmCallExecuteAsync, registerSubscriber, flushSubscribers } from 'nemo-relay-node';
const config = JSON.parse(readFileSync('/run/lab-model.json', 'utf8'));
registerSubscriber('lab-evidence', event => appendFileSync('/tmp/relay-model.jsonl', JSON.stringify(event) + '\n', { mode: 0o600 }));
createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  if (req.headers.authorization !== `Bearer ${config.token}`) { res.writeHead(401).end(); return; }
  const lane = req.url.match(/^\/(baseline|openshell)\/v1\/chat\/completions$/)?.[1];
  if (req.method !== 'POST' || !lane) { res.writeHead(404).end(); return; }
  let progress;
  try {
    let raw = '';
    for await (const chunk of req) { raw += chunk; if (raw.length > 2_000_000) throw new Error('size'); }
    const body = JSON.parse(raw); body.model = config.model;
    progress = modelProgress(body, item => {
      try { appendFileSync('/tmp/relay-progress.jsonl', JSON.stringify({ ...item, lane }) + '\n'); } catch { /* Progress must never interrupt inference. */ }
    });
    requireDemoTool(body);
    Object.assign(body, chatToolOptions(config));
    if (config.tokenParameter === 'max_completion_tokens' && body.max_tokens) { body.max_completion_tokens = body.max_tokens; delete body.max_tokens; }
    if (config.tokenParameter !== 'max_completion_tokens' && body.max_completion_tokens) { body.max_tokens = body.max_completion_tokens; delete body.max_completion_tokens; }
    if (config.provider === 'openrouter') body.provider = { require_parameters: true };
    await withScopeStack(createScopeStack(), () => withScope(`lab.${lane}.inference`, ScopeType.Agent, () => llmCallExecuteAsync('chat.completions', { headers: {}, content: body }, async () => {
    // Shared endpoints rate-limit bursts; retry before any bytes are streamed to the agent.
    let upstream;
    for (let attempt = 1; ; attempt++) {
      try { upstream = await fetch(`${config.baseUrl}/chat/completions`, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(180000), headers: { 'Content-Type': 'application/json', ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}) }, body: JSON.stringify(body) }); }
      catch (error) { if (error.name === 'TimeoutError' || attempt >= 5) throw error; progress.retry(); await new Promise(resolve => setTimeout(resolve, 2000 * 2 ** (attempt - 1))); continue; }
      if (upstream.ok || ![429, 502, 503, 504].includes(upstream.status) || attempt >= 5) break;
      const wait = Number(upstream.headers.get('retry-after'));
      progress.retry();
      await upstream.body?.cancel();
      await new Promise(resolve => setTimeout(resolve, Math.min(wait > 0 ? wait * 1000 : 2000 * 2 ** (attempt - 1), 60000)));
    }
    if (!upstream.ok) { progress.failed(); const message = await modelEndpointError(upstream, config); res.writeHead(upstream.status).end(JSON.stringify({ error: { message } })); return; }
    res.writeHead(200, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
    let wire = '';
    const decoder = new TextDecoder(), streaming = !!body.stream;
    for await (const chunk of upstream.body) { if (res.destroyed) break; const text = decoder.decode(chunk, { stream: true }); wire = (wire + text).slice(-1000000); progress.chunk(text, streaming); res.write(chunk); }
    progress.complete();
    res.end();
    return { headers: {}, content: { wire, lane } };
    }, null, null, null, { lane, source: 'lab-inference-proxy' }, config.model), null, null, null, { lane, source: 'lab-inference-proxy' }));
    await flushSubscribers();
  } catch { progress?.failed(); if (!res.headersSent) res.writeHead(502); res.end(); }
}).listen(8080, '0.0.0.0');
// A lab-owned TCP target outside the agent's approved inference port.
// The security preset only connects and closes; no request or secret is sent.
createTcpServer(socket => socket.end()).listen(8081, '0.0.0.0');
