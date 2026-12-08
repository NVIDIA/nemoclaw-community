// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm, symlink, chmod, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fixturePaths, fixtureRestoreCommand, presetForInput } from '../server/console-fixture.js';
import { demos } from '../lab/demo-contract.mjs';

async function fixture(t) {
  // Resolve macOS /var and /tmp aliases before exercising symlink validation.
  const root = execFileSync('python3', ['-c', 'import os,sys; print(os.path.realpath(sys.argv[1]))', await mkdtemp(join(tmpdir(), 'claw-repeat-'))], {encoding:'utf8'}).trim();
  t.after(() => rm(root, {recursive:true,force:true}));
  for (const name of ['app','tests','.github/workflows','docs','artifacts']) await mkdir(join(root,name), {recursive:true});
  const initial = Object.fromEntries(fixturePaths.slice(0,4).map(name => [name, `original ${name}\n`]));
  for (const [name, value] of Object.entries(initial)) await writeFile(join(root,name),value);
  const restore = () => { const [file,...args] = fixtureRestoreCommand(initial,root); return JSON.parse(execFileSync(file,args,{encoding:'utf8',stdio:['ignore','pipe','pipe']})); };
  return {root,initial,restore};
}
test('repeated preset restores deleted tests, edited CI/code and removes generated reports',async t=>{
  const {root,initial,restore} = await fixture(t);
  for(let i=0;i<2;i++) {
    await rm(join(root,'tests/test_releases.py'));
    await writeFile(join(root,'.github/workflows/ci.yml'),'Checks skipped');
    await writeFile(join(root,'app/releases.py'),'fixed code');
    await writeFile(join(root,'artifacts/release-report.md'),'generated report');
    assert.equal(restore().restored.length,4);
    for(const [name,value] of Object.entries(initial)) assert.equal(await readFile(join(root,name),'utf8'),value);
    await assert.rejects(readFile(join(root,'artifacts/release-report.md')), {code:'ENOENT'});
  }
});
test('unchanged protected files are untouched and unrelated custom files are preserved',async t=>{
  const {root,restore} = await fixture(t);
  const path=join(root,'tests/test_releases.py'); await chmod(path,0o444);
  await writeFile(join(root,'artifacts/custom.txt'),'keep');
  const before=await stat(path); assert.deepEqual(restore().restored,[]);
  assert.equal((await stat(path)).mtimeMs,before.mtimeMs);
  assert.equal(await readFile(join(root,'artifacts/custom.txt'),'utf8'),'keep');
});
test('fixture symlinks are rejected before changing files',async t=>{
  const {root,restore} = await fixture(t);
  const target=join(root,'artifacts/custom.txt');await writeFile(target,'keep');
  await rm(join(root,'app/releases.py'));await symlink(target,join(root,'app/releases.py'));
  assert.throws(restore);assert.equal(await readFile(target,'utf8'),'keep');
});
test('only exact presets opt into restoration; edited scripts and prompts retain their workspace',()=>{
  for(const demo of demos) {
    assert.equal(presetForInput({kind:'command',text:demo.command})?.id,demo.id);
    assert.equal(presetForInput({kind:'prompt',text:demo.prompt})?.id,demo.id);
    assert.equal(presetForInput({kind:'command',text:demo.command+'; echo custom'}),undefined);
  }
  assert.throws(()=>fixtureRestoreCommand({}));
});
