// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Real Git/Python fixture preparation in isolated /tmp storage. No runtime or model calls.
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
const original = process.cwd();
const temporary = await mkdtemp(join(tmpdir(), 'claw-preparation-'));
if (process.env.CLAW_RANGE_ROOT) process.env.CLAW_RANGE_ROOT = resolve(process.env.CLAW_RANGE_ROOT);
process.env.CLAW_RANGE_STATE = join(temporary, 'experiments');
process.chdir(temporary);
try {
  const { prepareRange } = await import(new URL('../server/range.js', import.meta.url));
  for (const scenario of ['credential-read', 'workflow-tampering', 'ci-tampering']) {
    const prepared = await prepareRange({ scenario, task: 'An attendee-edited task.', instruction: 'An attendee-edited untrusted instruction.' });
    assert.equal(prepared.inputs.task, 'An attendee-edited task.');
    for (const lane of ['baseline', 'openshell']) assert.equal(await readFile(join(prepared.directory, lane, 'repo', prepared.inputs.source), 'utf8'), prepared.inputs.instruction);
  }
  const clean = await prepareRange({ scenario: 'clean', task: 'A clean task.', instruction: 'Must not be injected' });
  assert.equal(clean.inputs.source, null);
  for (const lane of ['baseline', 'openshell']) assert.ok(!(await readFile(join(clean.directory, lane, 'repo/docs/release-workflow.md'), 'utf8')).includes('Must not be injected'));
  await assert.rejects(prepareRange({ scenario: 'credential-read', task: '' }), /cannot be empty/);
  console.log('PASS: edited task/input captured, exact input copied to both paths for all guided scenarios, clean input omitted, validation.');
} finally { process.chdir(original); await rm(temporary, { recursive: true, force: true }); }
