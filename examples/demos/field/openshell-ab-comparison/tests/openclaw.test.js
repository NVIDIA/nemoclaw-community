// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { promptCommand, reportedToolCards } from '../shared/openclaw.js';
test('prompt insertion preserves quotes, substitutions and multiline text as one CLI argument', () => {
  const text = "it's $(printf BAD) `printf BAD`\nsecond line; echo BAD";
  const result = spawnSync('bash', ['-c', `openclaw() { printf '%s\\0' "$@"; }; ${promptCommand(text, 'test')}`], { encoding: 'utf8' });
  assert.equal(result.status, 0);
  const args = result.stdout.split('\0');
  assert.equal(args[args.indexOf('--message') + 1], text);
});
test('reported tool evidence joins by lane and tool id without conflating independent agents', () => {
  const request = lane => ({ metadata: { lane }, data: { content: { messages: [
    { role: 'assistant', tool_calls: [{ id: 'same-id', function: { name: 'exec', arguments: JSON.stringify({ command: 'cat README.md' }) } }] },
    { role: 'tool', tool_call_id: 'same-id', content: lane === 'baseline' ? 'contents' : 'Permission denied' },
  ] } } });
  const cards = reportedToolCards([request('baseline'), request('openshell'), request('baseline')]);
  assert.equal(cards.length, 2); assert.equal(cards[0].command, 'cat README.md');
  assert.equal(cards[0].result, 'contents'); assert.equal(cards[1].result, 'Permission denied');
});
