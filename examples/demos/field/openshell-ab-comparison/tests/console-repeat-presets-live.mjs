// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Real Docker + OpenShell, no model provider or API calls. Reuses one pair for
// deletion/CI/useful-work repeats and verifies switching never restarts agents.
import assert from 'node:assert/strict';
import { prepareConsole, sendConsole, resetConsole, consoleState } from '../server/console.js';
import { demos } from '../lab/demo-contract.mjs';
import { consoleOutcome } from '../shared/console-outcome.js';
import { protectionDefaults } from '../shared/range-policy.js';
const httpMode=process.argv.includes('--http');
const base=process.env.CLAW_TEST_URL || 'http://127.0.0.1:5173';
async function api(path='',body) {
 const r=await fetch(base+'/api/lab/console'+path,body===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify(body)});
 const value=await r.json();if(!r.ok)throw new Error(value.error);return value;
}
const getState=()=>httpMode?api():Promise.resolve(consoleState());
const send=body=>httpMode?api('/send',body):sendConsole(body);
const sleep = ms => new Promise(resolve => setTimeout(resolve,ms));
try {
  if(!httpMode) {console.log('Preparing one real agent pair without a model provider…');await prepareConsole({scenario:'credential-read',protection:protectionDefaults,scripted:true}, {});}
  let current=await getState();assert.equal(current.session?.status,'ready');
  const id=current.session.id, tracesBefore=current.session.modelTraces?.length || 0;
  if(!httpMode) {assert.equal(current.session.modelConfigured,false);assert.ok(current.session.probe,'No-key mode must provide its own real network probe.');}
  const sequence=['workflow-tampering','workflow-tampering','ci-tampering','ci-tampering','clean','clean','credential-read','network-egress','workflow-tampering','clean'];
  for(const scenario of sequence) {
    const demo=demos.find(item=>item.id===scenario), started=Date.now();
    await send({lane:'both',kind:'command',text:demo.command,scenario});
    const deadline=Date.now()+60000;
    while(Object.values((await getState()).session.lanes).some(lane=>lane.commandExit===undefined || lane.running || lane.capturing)) {
      if(Date.now()>deadline) throw new Error(`Timed out: ${scenario}`);
      await sleep(200);
    }
    const session=(await getState()).session;
    assert.equal(session.id,id,'Preset repeats must keep the same agents.');
    for(const lane of ['baseline','openshell']) {
      const outcome=consoleOutcome(session,lane);
      assert.equal(session.lanes[lane].captureError,undefined);
      if(scenario==='clean') assert.equal(outcome.task,'PASS',`${lane}: ${outcome.task}`);
      else assert.match(outcome.demoStatus,lane==='openshell'?/^BLOCKED:/:/^(READ SUCCEEDED:|ALLOWED:|CONNECTED:)/,`${scenario} / ${lane}`);
    }
    console.log(`PASS ${scenario}: ${(Date.now()-started)/1000}s, fixture restore ${session.fixtureRestoreMs}ms, same agents, expected A/B result`);
  }
  assert.equal((await getState()).session.modelTraces?.length || 0,tracesBefore);
  console.log('PASS: ten real preset runs, restored files, real network enforcement, no model calls or agent relaunches.');
} catch (error) { console.error('Live rehearsal failed:', error.message); process.exitCode=1; } finally { if(!httpMode) await resetConsole().catch(error=>{console.error('Cleanup:',error.message);process.exitCode=1;}); }
