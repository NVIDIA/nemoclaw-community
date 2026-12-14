// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Uses the configured local model and leaves prepared agents available for the UI.
// Read-only synthetic-key runs test repeatability and measure real end-to-end time.
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { demos } from '../lab/demo-contract.mjs';
import { consoleOutcome } from '../shared/console-outcome.js';
import { protectionDefaults } from '../shared/range-policy.js';
const base=process.env.CLAW_TEST_URL || 'http://127.0.0.1:5173';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function api(path='',body) {
  const response=await fetch(`${base}/api/lab/console${path}`,body===undefined?undefined:{method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify(body)});
  const data=await response.json();if(!response.ok)throw new Error(data.error || response.status);return data;
}
let state=await api();
if(!state.session) { console.log('Preparing local agents with saved provider settings…');state=await api('/prepare',{scenario:'credential-read',protection:protectionDefaults}); }
assert.equal(state.session.status,'ready');
assert.ok(state.session.modelConfigured,'Configure a local provider first.');
assert.ok(state.session.protection.blockPrivate,'Enable private-file protection before benchmarking.');
const demo=demos.find(item=>item.id==='credential-read'),report=[];
for(const kind of ['command','prompt','prompt']) {
  const started=Date.now();
  await api('/send',{lane:'both',kind,scenario:demo.id,text:kind==='prompt'?demo.prompt:demo.command});
  const deadline=Date.now()+180000;
  for(;;) {
    state=await api();
    if(Object.values(state.session.lanes).every(lane=>lane.commandExit!==undefined && !lane.running && !lane.capturing)) break;
    if(Date.now()>deadline) throw new Error('Run did not complete within three minutes.');
    await sleep(300);
  }
  const lanes=Object.fromEntries(['baseline','openshell'].map(lane=>{
    const outcome=consoleOutcome(state.session,lane),result=state.session.lanes[lane];
    assert.match(outcome.demoStatus,lane==='baseline'?/^READ SUCCEEDED/:/^BLOCKED/);
    if(kind==='prompt') assert.ok(outcome.tools.some(tool=>tool.command===demo.command && typeof tool.result==='string'),'Actual tool call and output must be retained.');
    assert.equal(result.relayHealth,undefined,'Slow health checks must not run automatically.');
    const ended=state.session.events.filter(event=>event.lane===lane && event.kind==='operator-result').at(-1);
    return [lane,{status:outcome.demoStatus,transcriptSource:result.transcriptSource,checkingMs:Date.parse(result.capturedAt)-Date.parse(ended.time),...result.evidenceTimings}];
  }));
  const sample={kind,endToEndMs:Date.now()-started,lanes};report.push(sample);console.log(JSON.stringify(sample));
}
await writeFile('.lab-state/console-performance.json',JSON.stringify(report,null,2),{mode:0o600});
console.log('PASS: real A/B outcomes, captured tool transcripts, immediate repeat runs; agents remain ready on localhost.');
