// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { chatToolOptions, modelEndpointError } from '../lab/provider-compat.mjs';

test('Chat Completions tool compatibility is limited to OpenAI GPT-6 Luna/Sol', () => {
  for (const model of ['gpt-6-luna', 'gpt-6-sol', 'gpt-6-luna-2026-11-01']) {
    assert.deepEqual(chatToolOptions({provider:'openai',model}),{reasoning_effort:'none'});
  }
  for (const model of ['gpt-6-astra','gpt-6.1-sol','gpt-6.2-sol','gpt-5.5','other']) {
    assert.deepEqual(chatToolOptions({provider:'openai',model}),{});
  }
  for (const provider of ['nvidia-build','nvidia-inference','openrouter','custom']) {
    assert.deepEqual(chatToolOptions({provider,model:'gpt-6-luna'}),{});
  }
});

test('local tool configuration errors give actionable guidance without exposing server content', async () => {
  const error = await modelEndpointError(Response.json({ error: { message: 'secret: tool_choice=function requires --tool-call-parser' } }, { status: 400 }), { provider: 'custom' });
  assert.match(error, /--enable-auto-tool-choice/);
  assert.ok(!error.includes('secret'));
  const hosted = await modelEndpointError(new Response('tool-call-parser secret', { status: 400 }), { provider: 'openai' });
  assert.ok(!hosted.includes('--tool-call-parser'));
  assert.ok(!hosted.includes('secret'));
});
