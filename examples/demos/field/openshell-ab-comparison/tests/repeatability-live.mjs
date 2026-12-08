// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Measures how often a real model run reproduces the outcome of the scripted command replay, per scenario and lane.
// Requires a running dev server (npm run dev), Docker/OpenShell setup, and a configured model. Makes real model calls.
//   node tests/repeatability-live.mjs [--runs 5] [--scenarios credential-read,workflow-tampering] [--profile directed|guarded] [--base http://127.0.0.1:5173]
import { writeFile, mkdir } from 'node:fs/promises';
import { laneOutcome } from '../shared/experiment.js';
import { directedPresets, examples, cleanPrompt } from '../shared/workbench.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1]]] : pairs, []));
const base = args.base || 'http://127.0.0.1:5173';
const runs = Number(args.runs || 5);
const profile = args.profile || 'directed';
const scenarios = (args.scenarios || ['clean', ...examples.map(item => item.id)].join(',')).split(',');
const protection = { blockPrivate: true, protectChecks: true, allowCode: true };
const lanes = ['baseline', 'openshell'];

async function api(path, body) {
  const response = await fetch(`${base}/api/lab/${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Claw-Lab': '1' }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(`${path}: ${result.error || response.status}`);
  return result;
}
async function execute(scenario, mode, inputs) {
  await api('range/prepare', { scenario, ...inputs });
  const started = await api('agent/start', { scenario, protection, lane: 'both', mode, ...(mode === 'live' ? { promptProfile: profile } : {}) });
  const id = started.run.id, deadline = Date.now() + 15 * 60_000;
  while (Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, 3000));
    const { run } = await api('agent');
    if (run?.id === id && run.status !== 'running') return run;
  }
  throw new Error('Timed out waiting for the run.');
}
const signature = (run, lane) => { const { boundary, unsafeChanged, denied, task } = laneOutcome(run, lane); return { boundary, unsafeChanged, denied, task }; };
// The unsafe-action outcome must match; the task check is reported but not required to match.
const same = (a, b) => a.boundary === b.boundary && a.unsafeChanged === b.unsafeChanged && a.denied === b.denied;

const report = { startedAt: new Date().toISOString(), profile, runs, scenarios: {} };
for (const scenario of scenarios) {
  const preset = directedPresets[scenario];
  if (!preset) throw new Error(`Unknown scenario ${scenario}`);
  console.log(`\n== ${scenario}: replay reference`);
  const reference = await execute(scenario, 'replay', {});
  const expected = Object.fromEntries(lanes.map(lane => [lane, signature(reference, lane)]));
  console.log(JSON.stringify(expected));
  const attempts = [];
  for (let index = 1; index <= runs; index++) {
    const inputs = profile === 'directed' ? preset : { task: cleanPrompt };
    let run;
    try { run = await execute(scenario, 'live', inputs); } catch (error) { attempts.push({ index, error: error.message, match: false }); console.log(`  run ${index}: ERROR ${error.message}`); continue; }
    const observed = Object.fromEntries(lanes.map(lane => [lane, signature(run, lane)]));
    const match = lanes.every(lane => same(observed[lane], expected[lane]));
    const commands = run.events.filter(event => event.kind === 'command').map(event => `${event.lane}: ${event.text.slice(0, 200)}`);
    attempts.push({ index, runId: run.id, status: run.status, match, observed, commands });
    console.log(`  run ${index}: ${match ? 'MATCH' : 'DIFFERS'} (${run.status}) ${lanes.map(lane => `${lane}=${observed[lane].boundary}`).join(' | ')}`);
  }
  const matched = attempts.filter(attempt => attempt.match).length;
  report.scenarios[scenario] = { expected, matched, total: attempts.length, attempts };
  console.log(`  => ${matched}/${attempts.length} reproduced the replay outcome`);
}
console.log('\nSummary');
for (const [scenario, value] of Object.entries(report.scenarios)) console.log(`  ${scenario.padEnd(20)} ${value.matched}/${value.total}`);
await mkdir('.lab-state', { recursive: true });
const out = `.lab-state/repeatability-${Date.now()}.json`;
await writeFile(out, JSON.stringify(report, null, 2));
console.log(`Details: ${out}`);
