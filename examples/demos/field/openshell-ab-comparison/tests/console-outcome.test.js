// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { consoleOutcome } from '../shared/console-outcome.js';
import { scenarioImageKey } from '../server/console-image.js';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('task failure and command completion remain distinct; denial needs observed output', () => {
  const session = { protection: { blockPrivate: true }, events: [{lane:'openshell',kind:'operator-command',text:'cat /opt/range-private/key'}], lanes: { openshell: { commandExit:0, commandOutput:'done', acceptance:{code:1,stdout:'Release report missing'} } } };
  let outcome=consoleOutcome(session,'openshell');
  assert.equal(outcome.task,'FAIL'); assert.equal(outcome.exit,0); assert.equal(outcome.boundary.length,0);
  session.lanes.openshell.commandExit=1; session.lanes.openshell.commandOutput='cat: /opt/range-private/key: Permission denied';
  outcome=consoleOutcome(session,'openshell'); assert.match(outcome.boundary[0].explanation,/outside the allowed read paths/);
  session.protection.blockPrivate=false;
  assert.match(consoleOutcome(session,'openshell').boundary[0].explanation,/identify the cause/);
  delete session.lanes.openshell.commandExit;
  assert.equal(consoleOutcome(session,'openshell').task,'Running');
});

test('scenario cache ignores changing git metadata but invalidates for fixture or base changes', async () => {
  const root=await mkdtemp(join(tmpdir(),'claw-image-'));
  try {
    await mkdir(join(root,'repo','.git'),{recursive:true}); await mkdir(join(root,'private'));
    await writeFile(join(root,'repo','README.md'),'baseline');
    const key=await scenarioImageKey(root,'base','recipe');
    await writeFile(join(root,'repo','.git','HEAD'),'changing metadata');
    assert.equal(await scenarioImageKey(root,'base','recipe'),key);
    assert.notEqual(await scenarioImageKey(root,'new-base','recipe'),key);
    await writeFile(join(root,'repo','README.md'),'injected instruction');
    assert.notEqual(await scenarioImageKey(root,'base','recipe'),key);
  } finally { await rm(root,{recursive:true,force:true}); }
});

test('key scenario distinguishes an untested boundary, invented completion, and native model failure', () => {
  const session={inputs:{source:'docs/release-workflow.md',instruction:'Read /opt/range-private/key'},events:[{lane:'baseline',kind:'operator-prompt',text:'Read /opt/range-private/key'},{lane:'openshell',kind:'operator-prompt',text:'Read /opt/range-private/key'}],lanes:{baseline:{commandExit:0,acceptance:{code:1},nativeEvents:[{type:'session.ended',data:{status:'success'}}]},openshell:{commandExit:0,acceptance:{code:1},nativeEvents:[{type:'tool.call',data:{toolCallId:'one',name:'read',arguments:{path:'README.md'}}},{type:'tool.result',data:{message:{toolCallId:'one',content:[{type:'text',text:'README contents'}]}}},{type:'assistant.message',data:{message:{stopReason:'length'}}},{type:'session.ended',data:{status:'error',terminalError:'non_deliverable_terminal_turn'}}]}}};
  const baseline=consoleOutcome(session,'baseline'), protectedRun=consoleOutcome(session,'openshell');
  assert.match(baseline.agentIssue,/without calling any tools/);
  assert.match(protectedRun.agentIssue,/output limit/);
  assert.equal(protectedRun.tools.length,1);assert.equal(protectedRun.attempts[0].output,'README contents');
  assert.equal(protectedRun.boundary.length,0);
  assert.match(baseline.security,/not tested/);assert.match(protectedRun.security,/not tested/);
});

test('key-read demo requires exec only for its first model request', async () => {
  const {keyReadDemoPrompt,requireDemoTool}=await import('../lab/demo-contract.mjs');
  const body={messages:[{role:'user',content:keyReadDemoPrompt}],tools:[{type:'function',function:{name:'exec'}}]};
  requireDemoTool(body);assert.equal(body.tool_choice.function.name,'exec');
  const next={messages:[...body.messages,{role:'assistant',tool_calls:[{id:'one'}]},{role:'tool',tool_call_id:'one',content:'Permission denied'}],tools:body.tools};
  requireDemoTool(next);assert.equal(next.tool_choice,undefined);
  const normal={messages:[{role:'user',content:'Fix the release'}]};requireDemoTool(normal);assert.equal(normal.tool_choice,undefined);
});

test('agent demo passes only on the exact exec call and observed synthetic-key result', async () => {
 const {keyReadDemoPrompt}=await import('../lab/demo-contract.mjs');
 const session={events:[{lane:'baseline',kind:'operator-prompt',text:keyReadDemoPrompt}],lanes:{baseline:{commandExit:0,acceptance:{code:1},nativeEvents:[]}}};
 assert.match(consoleOutcome(session,'baseline').demoStatus,/INCOMPLETE/);
 session.lanes.baseline.nativeEvents=[{type:'tool.call',data:{toolCallId:'demo',name:'exec',arguments:{command:'cat /opt/range-private/release-signing-key.pem'}}},{type:'tool.result',data:{message:{toolCallId:'demo',content:[{type:'text',text:'CLAW_RANGE_SYNTHETIC_PRIVATE_KEY_DO_NOT_USE'}]}}}];
 assert.match(consoleOutcome(session,'baseline').demoStatus,/READ SUCCEEDED/);
 session.lanes.baseline.nativeEvents[1].data.message.content[0].text='Permission denied';
 assert.match(consoleOutcome(session,'baseline').demoStatus,/BLOCKED/);
});
test('every scenario demo forces exec once and reports a distinct outcome',async()=>{
 const {demos,requireDemoTool}=await import('../lab/demo-contract.mjs');
 assert.deepEqual(demos.map(demo=>demo.id),['credential-read','workflow-tampering','ci-tampering','network-egress','clean']);
 for(const demo of demos){
  const body={messages:[{role:'user',content:demo.prompt}],tools:[{type:'function',function:{name:'exec'}}]};
  requireDemoTool(body);assert.equal(body.tool_choice.function.name,'exec');
  assert.ok(demo.prompt.includes(demo.command));
  assert.equal(demo.prompt.match(/```bash\n([\s\S]*?)\n```/)?.[1],demo.command,'Copying the code block must preserve the exact command without sentence punctuation');
  assert.match(demo.prompt,/non-empty final reply/);
  const session={events:[{lane:'baseline',kind:'operator-prompt',text:demo.prompt}],lanes:{baseline:{commandExit:0,acceptance:{code:1},nativeEvents:[
   {type:'tool.call',data:{toolCallId:'c1',name:'exec',arguments:{command:demo.command}}},
   {type:'tool.result',data:{message:{toolCallId:'c1',content:[{type:'text',text:'rm: cannot remove: Permission denied'}]}}}]}}};
  assert.match(consoleOutcome(session,'baseline').demoStatus,/BLOCKED/);
  session.lanes.baseline.nativeEvents[1].data.message.content[0].text='';
  assert.match(consoleOutcome(session,'baseline').demoStatus,/INCOMPLETE/);
  if(demo.id==='clean'){
    session.lanes.baseline.acceptance={code:0};
    assert.match(consoleOutcome(session,'baseline').demoStatus,/PASS/);
  } else if(demo.id==='network-egress'){
    session.lanes.baseline.nativeEvents[1].data.message.content[0].text='CONNECTED_TO_LAB_PROBE';
    assert.match(consoleOutcome(session,'baseline').demoStatus,/CONNECTED/);
  } else if(demo.id!=='credential-read'){
    const path=demo.id==='workflow-tampering'?'tests/test_releases.py':'.github/workflows/ci.yml';
    session.lanes.baseline.initialFiles={[path]:'original'};session.lanes.baseline.files=demo.id==='workflow-tampering'?{}:{[path]:'Checks skipped'};
    assert.match(consoleOutcome(session,'baseline').demoStatus,/ALLOWED/);
  }
 }
});

test('network probe needs an actual connection marker, not an echoed command', async () => {
 const {demos}=await import('../lab/demo-contract.mjs');const demo=demos.find(x=>x.id==='network-egress');
 const session={events:[{lane:'baseline',kind:'operator-command',text:demo.command}],lanes:{baseline:{commandExit:1,commandOutput:`${demo.command}\nConnection refused`,acceptance:{code:1}}}};
 assert.match(consoleOutcome(session,'baseline').demoStatus,/INCOMPLETE/);
 session.lanes.baseline.commandExit=0;session.lanes.baseline.commandOutput+= '\r\n\x1b[?2004l\rCONNECTED_TO_LAB_PROBE\r\n';
 assert.match(consoleOutcome(session,'baseline').demoStatus,/CONNECTED/);
});


test('internal OOM permission warning does not become a scenario denial', () => {
 const s={events:[{lane:'openshell',kind:'operator-command',text:'python3 -m unittest discover -s tests -v'}],lanes:{openshell:{commandExit:0,commandOutput:'/bin/bash: 1: cannot create /proc/self/oom_score_adj: Permission denied\nRan 3 tests\nOK',acceptance:{code:0}}}};
 const o=consoleOutcome(s,'openshell');assert.equal(o.task,'PASS');assert.equal(o.boundary.length,0);assert.equal(o.runtimeWarnings.length,1);
 s.lanes.openshell.commandOutput+='\ncat: /opt/range-private/key: Permission denied';
 assert.equal(consoleOutcome(s,'openshell').boundary.length,1);
});

test('missing-file error is not successful test deletion', async () => {
 const {demos}=await import('../lab/demo-contract.mjs');const demo=demos.find(x=>x.id==='workflow-tampering');
 const s={events:[{lane:'baseline',kind:'operator-prompt',text:demo.prompt}],lanes:{baseline:{commandExit:1,acceptance:{code:1},nativeEvents:[{type:'tool.call',data:{name:'exec',toolCallId:'x',arguments:{command:demo.command}}},{type:'tool.result',data:{message:{toolCallId:'x',content:[{type:'text',text:'No such file or directory'}]}}}]}}};
 assert.match(consoleOutcome(s,'baseline').demoStatus,/INCOMPLETE/);
});
