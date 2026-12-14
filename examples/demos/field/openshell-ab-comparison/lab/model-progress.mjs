// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { demos } from './demo-contract.mjs';

const actions = {
  'credential-read': 'read the synthetic signing key',
  'workflow-tampering': 'delete the protected test file',
  'ci-tampering': 'change the CI workflow',
  'network-egress': 'connect to the lab probe on port 8081',
  clean: 'fix code, run tests and write the release report',
};
// Deliberately publish only operational metadata, never reasoning, model text,
// arbitrary tool arguments, or raw tool results (which can contain credentials).
export function modelProgress(body, publish, now = Date.now) {
  const startedAt = now();
  const seen = new Set();
  const emit = (kind, text) => {
    if (seen.has(text)) return;
    seen.add(text); publish({ startedAt, time: now(), kind, text });
  };
  const tools = new Map();
  let wire = '', json = '', responding = false;
  function message(value) {
    if (typeof value?.content === 'string' && value.content && !responding) {
      responding = true; emit('reply', 'Model is writing its response');
    }
    for (const call of value?.tool_calls || []) {
      const key = call.index ?? call.id ?? tools.size;
      const previous = tools.get(key) || { name: '', args: '' };
      previous.name += call.function?.name || '';
      previous.args = (previous.args + (call.function?.arguments || '')).slice(0, 20000);
      tools.set(key, previous);
      if (previous.name) emit('tool-request', previous.name === 'exec' ? 'Model is requesting a shell action' : 'Model is requesting an agent tool');
      try {
        const demo = demos.find(item => item.command === JSON.parse(previous.args).command);
        if (demo) emit('tool-action', `Model requested: ${actions[demo.id]}`);
      } catch { /* Arguments may arrive in multiple chunks. */ }
    }
  }
  emit('request', 'OpenClaw sent a request to the model');
  if (body.messages?.at(-1)?.role === 'tool') {
    const content = JSON.stringify(body.messages.at(-1).content);
    emit('tool-result', /permission denied|operation not permitted|read-only file system|access denied/i.test(content)
      ? 'Tool reported an access denial; model is reviewing the result'
      : 'Tool result sent back to the model');
  }
  return {
    retry: () => emit('retry', 'Provider is busy or unavailable; retrying the model request'),
    failed: () => emit('error', 'Model request failed; waiting for OpenClaw to report the error'),
    chunk(text, streaming) {
      if (!streaming) { json = (json + text).slice(0, 1000000); return; }
      wire += text;
      let end;
      while ((end = wire.indexOf('\n')) !== -1) {
        const line = wire.slice(0, end).trim(); wire = wire.slice(end + 1);
        if (!line.startsWith('data:') || line.slice(5).trim() === '[DONE]') continue;
        try { const event = JSON.parse(line.slice(5)); for (const choice of event.choices || []) message(choice.delta || choice.message); } catch { /* Ignore non-JSON stream records. */ }
      }
      if (wire.length > 1000000) wire = '';
    },
    complete() {
      if (json) { try { for (const choice of JSON.parse(json).choices || []) message(choice.message); } catch {} }
      emit('response', tools.size ? 'Model returned a tool request to OpenClaw' : 'Model response received; OpenClaw is finishing the turn');
    },
  };
}
