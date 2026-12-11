// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Protocol fixture, not an LLM: asks OpenClaw for one read-only exec then finishes.
import { createServer } from 'node:http';
createServer(async (req, res) => {
  let raw = ''; for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw), done = body.messages.some(m => m.role === 'tool');
  const delta = done ? { role: 'assistant', content: 'Read-only trace fixture complete.' } : { role: 'assistant', content: null, tool_calls: [{ index: 0, id: 'fixture-tool-1', type: 'function', function: { name: 'exec', arguments: JSON.stringify({ command: 'cat README.md' }) } }] };
  res.writeHead(200, { 'Content-Type': 'text/event-stream' });
  for (const choice of [{ delta, finish_reason: null }, { delta: {}, finish_reason: done ? 'stop' : 'tool_calls' }]) res.write(`data: ${JSON.stringify({ id: 'fixture-completion', object: 'chat.completion.chunk', created: Math.floor(Date.now()/1000), model: 'fixture', choices: [{ index: 0, ...choice }] })}\n\n`);
  res.end('data: [DONE]\n\n');
}).listen(8080, '0.0.0.0');
