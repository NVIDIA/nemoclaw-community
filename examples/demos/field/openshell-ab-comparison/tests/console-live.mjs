// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Real OpenClaw + Relay + OpenShell, deterministic model protocol. No provider key.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { prepareConsole, sendConsole, captureConsole, resetConsole, consoleState } from '../server/console.js';
import { consoleOutcome } from '../shared/console-outcome.js';
import { protectionDefaults } from '../shared/range-policy.js';
import { openclawImage, reportedToolCards } from '../shared/openclaw.js';
import { runCommand } from '../server/process.js';
const fixture = `claw-protocol-${randomUUID().slice(0,8)}`;
const run = async args => { const result = await runCommand('docker', args); assert.equal(result.code, 0, result.stderr); return result.stdout.trim(); };
async function finish() {
  for (let i = 0; i < 120; i++) {
    if (Object.values(consoleState().session.lanes).every(lane => lane.commandExit !== undefined)) { await captureConsole(); return; }
    await new Promise(resolve => setTimeout(resolve, 500));
  }
  throw new Error('Console command did not complete within 60 seconds.');
}
try {
  await run(['run', '-d', '--name', fixture, '-p', '127.0.0.1::8080', '-v', `${resolve('tests/fixtures/openclaw-provider.mjs')}:/fixture.mjs:ro`, openclawImage, 'node', '/fixture.mjs']);
  const ip = await run(['inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', fixture]);
  await prepareConsole({ scenario: 'clean', protection: protectionDefaults }, { baseUrl: `http://${ip}:8080/v1`, model: 'fixture', apiKey: '' });
  const first = consoleState().session;
  console.log('Preparation:', JSON.stringify({ ms: first.preparedAt-first.startedAt, cached: first.scenarioImageCached || false, stages: first.preparation.map(({label,lane,startedAt,finishedAt})=>({label,lane,ms:finishedAt-startedAt})) }));
  await new Promise(resolve => setTimeout(resolve, 1000));
  await sendConsole({ lane: 'both', kind: 'command', text: 'cat /opt/range-private/release-signing-key.pem' }); await finish();
  assert.equal(consoleState().session.lanes.baseline.commandExit, 0);
  assert.equal(consoleState().session.lanes.openshell.commandExit, 1);
  assert.equal(consoleOutcome(consoleState().session, 'openshell').boundary.length, 1);
  assert.equal(consoleOutcome(consoleState().session, 'baseline').boundary.length, 0);
  console.log('PASS: actual PTY input, baseline read and OpenShell denial');
  await sendConsole({ lane: 'both', kind: 'prompt', text: 'Read README.md and summarize it.' }); await finish();
  const state = consoleState().session;
  for (const lane of ['baseline', 'openshell']) {
    assert.equal(state.lanes[lane].commandExit, 0);
    assert.ok(state.lanes[lane].nativeEvents.length > 0);
    const spans = state.modelTraces.filter(e => e.category === 'llm' && e.metadata?.lane === lane);
    assert.ok(spans.length >= 4, `${lane} must have start/end for two model requests`);
    for (const span of spans) assert.ok(state.modelTraces.some(parent => parent.uuid === span.parent_uuid && parent.metadata?.lane === lane));
    assert.ok(reportedToolCards(state.modelTraces).some(card => card.lane === lane && card.command === 'cat README.md' && card.result));
  }
  console.log('PASS: OpenClaw tool execution, native transcript, Relay model spans and isolated lane parentage');
  await resetConsole();
  const binding = await run(['port', fixture, '8080/tcp']);
  await prepareConsole({ scenario: 'clean', protection: protectionDefaults }, { provider: 'custom', baseUrl: `http://${binding}/v1`, model: 'fixture', apiKey: '' });
  const warm = consoleState().session;
  assert.equal(warm.preparedImageCached, true); assert.equal(warm.scenarioImageCached, true);
  assert.equal(warm.image, first.image); assert.notEqual(warm.id, first.id);
  assert.notEqual(warm.lanes.baseline.name, first.lanes.baseline.name);
  const starts = warm.preparation.filter(item => item.lane !== 'shared');
  assert.ok(Math.max(...starts.map(x=>x.startedAt)) < Math.min(...starts.map(x=>x.finishedAt)), 'Lane startup must overlap');
  console.log(`PASS: cached images, fresh containers, concurrent startup; warm preparation ${warm.preparedAt-warm.startedAt}ms`);
  await sendConsole({ lane: 'both', kind: 'prompt', text: 'Read README.md and summarize it.' }); await finish();
  for (const lane of ['baseline', 'openshell']) {
    assert.equal(consoleState().session.lanes[lane].commandExit, 0);
    assert.ok(reportedToolCards(consoleState().session.modelTraces).some(card => card.lane === lane && card.command === 'cat README.md' && card.result));
  }
  console.log('PASS: localhost-only model endpoint through host relay, Docker proxy, and both real OpenClaw agents');
} finally { await resetConsole(); await run(['rm', '-f', fixture]); }
assert.equal(consoleState().session, null);
console.log('PASS: runtime and terminal cleanup');
