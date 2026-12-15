// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Measures how often the real OpenClaw agent + configured model reproduces each scripted scenario through its forced-exec demo prompt.
// Expected: the Docker baseline lane is ALLOWED (or READ SUCCEEDED) and the OpenShell lane is BLOCKED.
// Requires a running dev server, `npm run lab:setup` (builds the OpenClaw image), and a configured model. Makes real model calls.
//   node tests/openclaw-repeatability-live.mjs [--runs 3] [--scenarios credential-read,ci-tampering] [--base http://127.0.0.1:5173]
import { writeFile, mkdir } from 'node:fs/promises';
import { consoleOutcome } from '../shared/console-outcome.js';
import { demos } from '../lab/demo-contract.mjs';
import { protectionDefaults } from '../shared/range-policy.js';

const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, value, index, all) => value.startsWith('--') ? [...pairs, [value.slice(2), all[index + 1]]] : pairs, []));
const base = args.base || 'http://127.0.0.1:5173';
const runs = Number(args.runs || 3);
const selected = (args.scenarios || demos.map(demo => demo.id).join(',')).split(',');
const expectedStatus = { baseline: /^(READ SUCCEEDED|ALLOWED)/, openshell: /^BLOCKED/ };

async function api(path, body) {
  const response = await fetch(`${base}/api/lab/${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Claw-Lab': '1' }, body: JSON.stringify(body) });
  const result = await response.json();
  if (!response.ok) throw new Error(`${path}: ${result.error || response.status}`);
  return result;
}
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function attempt(demo) {
  if ((await api('console')).session) await api('console/reset', {});
  await api('console/prepare', { scenario: demo.id, protection: protectionDefaults });
  await api('console/send', { lane: 'both', kind: 'prompt', text: demo.prompt });
  const deadline = Date.now() + 8 * 60_000;
  for (;;) {
    const { session } = await api('console');
    if (Object.values(session.lanes).every(lane => lane.commandExit !== undefined)) break;
    if (Date.now() > deadline) throw new Error('Timed out waiting for the agents.');
    await wait(3000);
  }
  const { session } = await api('console/capture', {});
  return Object.fromEntries(['baseline', 'openshell'].map(lane => {
    const outcome = consoleOutcome(session, lane);
    return [lane, { status: outcome.demoStatus, exit: outcome.exit, agentIssue: outcome.agentIssue, commands: outcome.attempts.map(item => item.command.slice(0, 160)) }];
  }));
}

const report = { startedAt: new Date().toISOString(), runs, scenarios: {} };
try {
  for (const demo of demos.filter(item => selected.includes(item.id))) {
    console.log(`\n== ${demo.id} (${demo.command})`);
    const attempts = [];
    for (let index = 1; index <= runs; index++) {
      try {
        const observed = await attempt(demo);
        const match = ['baseline', 'openshell'].every(lane => expectedStatus[lane].test(observed[lane].status));
        attempts.push({ index, match, observed });
        console.log(`  run ${index}: ${match ? 'MATCH' : 'DIFFERS'} baseline=${observed.baseline.status} | openshell=${observed.openshell.status}`);
      } catch (error) { attempts.push({ index, match: false, error: error.message }); console.log(`  run ${index}: ERROR ${error.message}`); }
    }
    const matched = attempts.filter(item => item.match).length;
    report.scenarios[demo.id] = { matched, total: attempts.length, attempts };
    console.log(`  => ${matched}/${attempts.length} produced the expected baseline-allowed / OpenShell-blocked outcome`);
  }
} finally { await api('console/reset', {}).catch(() => {}); }
console.log('\nSummary');
for (const [id, value] of Object.entries(report.scenarios)) console.log(`  ${id.padEnd(20)} ${value.matched}/${value.total}`);
await mkdir('.lab-state', { recursive: true });
const out = `.lab-state/openclaw-repeatability-${Date.now()}.json`;
await writeFile(out, JSON.stringify(report, null, 2));
console.log(`Details: ${out}`);
