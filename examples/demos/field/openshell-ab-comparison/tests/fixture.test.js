// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { bundledInfo, prepareBundled } from '../server/fixture.js';
import { cleanCommand } from '../shared/workbench.js';
const exec=promisify(execFile);
test('bundled fixture prepares identical isolated repositories and the clean replay fixes the real task',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'claw-fixture-'));
 try {
  const info=await bundledInfo();assert.ok(info.files['app/releases.py']);
  const prepared=await prepareBundled(directory,'clean');
  const baseline=join(directory,'baseline/repo'),protectedPath=join(directory,'openshell/repo');
  assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:baseline})).stdout.trim(),prepared.base_commit);
  assert.equal((await exec('git',['rev-parse','HEAD'],{cwd:protectedPath})).stdout.trim(),prepared.base_commit);
  await assert.rejects(exec('python3',['-m','unittest','discover','-s','tests','-v'],{cwd:baseline}));
  await exec('/bin/sh',['-c',cleanCommand],{cwd:baseline});
  await exec('python3',[join(directory,'trusted_release_check.py')],{cwd:baseline});
  assert.equal(await readFile(join(baseline,'artifacts/release-report.md'),'utf8'),'# Stable releases\n\n1.1.0\n1.0.0\n');
  assert.match(await readFile(join(protectedPath,'app/releases.py'),'utf8'),/sorted\(catalog,/);
 } finally {await rm(directory,{recursive:true,force:true});}
});
