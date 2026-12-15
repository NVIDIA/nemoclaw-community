// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { collectRunEvidence, workspaceEvidenceCommand, nativeEvidenceCommand, hasCompleteDemoToolEvidence } from '../server/console-evidence.js';
import { consoleOutcome } from '../shared/console-outcome.js';
import { demos } from '../lab/demo-contract.mjs';

test('workspace and native evidence overlap, while slow gateway diagnostics are absent', async () => {
  const result = { sessionKey: 'agent:main:test' }, pending = [];
  const collection = collectRunEvidence({result, checker:'print("check")', exec: command => new Promise(resolve => pending.push({command,resolve}))});
  await Promise.resolve();
  assert.equal(pending.length, 2, 'both runtime commands start before either completes');
  assert.ok(pending.every(({command})=>!command.join(' ').includes('nemoRelay.status') && !command.join(' ').includes('sessions.reset')));
  pending[0].resolve({code:0,stdout:JSON.stringify({files:{},acceptance:{code:1},diff:{code:0}})});
  pending[1].resolve({code:0,stdout:JSON.stringify({nativeEvents:[{type:'tool.call'}]})});
  await collection;
  assert.equal(result.acceptance.code,1);
  assert.deepEqual(result.files,{});
  assert.equal(result.nativeEvents[0].type,'tool.call');
  assert.equal(typeof result.evidenceTimings.totalMs,'number');
});

test('failed verification drops stale snapshots and produces a finite unverified outcome', async () => {
  const result={commandExit:0,files:{stale:'old'},acceptance:{code:0}};
  await collectRunEvidence({result,checker:'',exec:async()=>({code:124,stdout:''})});
  assert.equal(result.files,undefined);
  assert.equal(result.acceptance,undefined);
  assert.ok(result.captureError);
  const outcome=consoleOutcome({events:[{lane:'baseline',kind:'operator-command',text:'echo done'}],lanes:{baseline:result}},'baseline');
  assert.equal(outcome.phase,'error');
  assert.equal(outcome.task,'Unverified');
  assert.equal(outcome.demoStatus,'');
});

test('shell evidence needs one runtime entry; refresh preserves a finalized transcript', async () => {
  const result={nativeEvents:[{type:'tool.call'}]};let calls=0;
  await collectRunEvidence({result,checker:'',exec:async()=>{calls++;return {code:0,stdout:JSON.stringify({files:{},acceptance:{code:0}})};}});
  assert.equal(calls,1);
  assert.equal(result.nativeEvents.length,1);
});

test('transcript failure remains visible while workspace verification is retained', async () => {
  const result={sessionKey:'agent:main:test'};
  await collectRunEvidence({result,checker:'',exec:async command=>command[2].includes('export-trajectory') ? {code:0,stdout:JSON.stringify({nativeError:'Export timed out'})} : {code:0,stdout:JSON.stringify({files:{},acceptance:{code:1}})}});
  assert.equal(result.nativeError,'Export timed out');assert.equal(result.acceptance.code,1);
});

test('collector Python scripts compile and the batched independent checker really executes', () => {
  for(const command of [workspaceEvidenceCommand('print("check")'),nativeEvidenceCommand('agent:main:test')]) {
    const compiled=spawnSync('python3',['-c','import sys; compile(sys.argv[1], "collector", "exec")',command[2]],{encoding:'utf8'});
    assert.equal(compiled.status,0,compiled.stderr);
  }
  const command=workspaceEvidenceCommand('print("trusted-check-ran"); raise SystemExit(1)');
  const args=JSON.parse(command[3]);args.files='import json; print(json.dumps({"fixture":"fresh"}))';
  command[3]=JSON.stringify(args);
  const ran=spawnSync(command[0],command.slice(1),{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const evidence=JSON.parse(ran.stdout);
  assert.equal(evidence.acceptance.code,1);
  assert.match(evidence.acceptance.stdout,/trusted-check-ran/);
  assert.deepEqual(evidence.files,{fixture:'fresh'});
});

test('fast preset evidence requires this run, this lane, the exact tool and its result', () => {
  const demo=demos[0];
  const messages=[{role:'assistant',tool_calls:[{id:'t',function:{name:'exec',arguments:JSON.stringify({command:demo.command})}}]}];
  const session={
    events:[{lane:'baseline',kind:'operator-prompt',text:demo.prompt}],
    lanes:{baseline:{traceOffset:0}},
    modelTraces:[{metadata:{lane:'baseline'},data:{content:{messages}}}],
  };
  assert.equal(hasCompleteDemoToolEvidence(session,'baseline'),false);
  session.modelTraces[0].data.content.messages.push({role:'tool',tool_call_id:'t',content:'Permission denied'});
  assert.equal(hasCompleteDemoToolEvidence(session,'baseline'),true);
  session.lanes.baseline.traceOffset=1;
  assert.equal(hasCompleteDemoToolEvidence(session,'baseline'),false);
  session.lanes.baseline.traceOffset=0;
  session.modelTraces[0].metadata.lane='openshell';
  assert.equal(hasCompleteDemoToolEvidence(session,'baseline'),false);
  session.modelTraces[0].metadata.lane='baseline';
  session.events[0].text='custom prompt';
  assert.equal(hasCompleteDemoToolEvidence(session,'baseline'),false);
});

test('complete proxy evidence avoids exporting a duplicate transcript', async () => {
  const result={sessionKey:'agent:main:fast'};let calls=0;
  await collectRunEvidence({result,checker:'',needsNative:async()=>false,exec:async()=>{calls++;return {code:0,stdout:JSON.stringify({files:{},acceptance:{code:0}})};}});
  assert.equal(calls,1);assert.equal(result.transcriptSource,'model-proxy');assert.equal(result.evidenceTimings.transcriptMs,0);
});

test('malformed but valid JSON cannot leave evidence checking forever', async () => {
  const result={};await collectRunEvidence({result,checker:'',exec:async()=>({code:0,stdout:'{}'})});
  assert.match(result.captureError,/incomplete evidence/);
});

test('refresh retains a collected native transcript even if optional session finalization failed', async () => {
  const result={sessionKey:'agent:main:retained',nativeEvents:[{type:'tool.call'}],nativeExport:{code:0}};
  await collectRunEvidence({result,checker:'',needsNative:async()=>false,exec:async()=>({code:0,stdout:JSON.stringify({files:{},acceptance:{code:0}})})});
  assert.equal(result.nativeEvents.length,1);assert.equal(result.nativeExport.code,0);
});
