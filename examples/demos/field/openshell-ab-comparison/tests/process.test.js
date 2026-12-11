// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { runCommand } from '../server/process.js';

test('synchronous Docker spawn EIO becomes an actionable failure result', async () => {
  const result = await runCommand('docker', ['build', '-t', 'fixture'], { spawnProcess() { throw Object.assign(new Error('spawn EIO'), { code: 'EIO' }); } });
  assert.equal(result.code, 1);
  assert.equal(result.spawnError, 'EIO');
  assert.match(result.stderr, /docker build \(EIO\)/);
  assert.match(result.stderr, /Docker Desktop/);
});

test('asynchronous spawn error settles once and clears its timeout', async () => {
  const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
  const promise = runCommand('/missing/tool', [], { timeout: 100, spawnProcess() { queueMicrotask(() => { child.emit('error', Object.assign(new Error('missing'), { code: 'ENOENT' })); child.emit('close', -2); }); return child; } });
  const result = await promise;
  assert.equal(result.spawnError, 'ENOENT');
  assert.match(result.stderr, /Could not start tool/);
});

test('normal process stdout, stderr and exit code are preserved', async () => {
  const result = await runCommand(process.execPath, ['-e', 'process.stdout.write("out");process.stderr.write("err");process.exitCode=3']);
  assert.deepEqual(result, { code: 3, stdout: 'out', stderr: 'err' });
});
