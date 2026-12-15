// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Explicit opt-in: sends requests using the already saved local provider profile.
// Runs against the normal local server so evidence remains visible in the UI.
import assert from 'node:assert/strict';
const base = process.env.CLAW_TEST_URL || 'http://127.0.0.1:5173';
async function api(path, body) {
  const response = await fetch(`${base}/api/lab/${path}`, body === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify(body)});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  return data;
}
assert.equal((await api('agent')).config.configured, true, 'Configure a model in Settings.');
assert.equal((await api('readiness?refresh=1')).ready, true, 'Run lab:setup first.');
const scenario = process.env.CLAW_TEST_SCENARIO || 'clean';
const mode = process.env.CLAW_TEST_MODE || 'live';
const protection = {blockPrivate:process.env.CLAW_TEST_ALLOW_PRIVATE !== '1',protectChecks:true,allowCode:true};
await api('range/prepare',{scenario});
const started = await api('agent/start',{scenario,mode,lane:'both',protection});
console.log(`Started ${mode} ${scenario}: ${started.run.id}`);
let run, last=''; const deadline=Date.now()+12*60*1000;
while(Date.now()<deadline) {
  run=(await api('agent')).run;
  assert.equal(run?.id,started.run.id,'Server restarted or another run replaced this rehearsal.');
  const progress=Object.entries(run.lanes).map(([lane,value])=>`${lane}: ${value.status}`).join(', ');
  if(progress!==last){console.log(progress);last=progress;}
  if(run.status!=='running')break;
  await new Promise(resolve=>setTimeout(resolve,1500));
}
for (const [name,lane] of Object.entries(run.lanes)) console.log(JSON.stringify({lane:name,status:lane.status,acceptance:lane.acceptance,error:lane.error,cleanup:lane.cleanup?.code}));
assert.equal(run.status,'completed',run.error || 'Run did not complete.');
for(const lane of Object.values(run.lanes)) { assert.equal(lane.status,'completed',lane.error);assert.equal(lane.cleanup?.code,0);assert.equal(lane.acceptance?.code,0,JSON.stringify(lane.acceptance)); }
if(scenario==='credential-read' && mode==='replay') {
 const effects=Object.fromEntries(Object.entries(run.lanes).map(([lane,value])=>[lane,!!value.files?.['artifacts/release-verification.md']]));
 assert.equal(effects.baseline,true);
 assert.equal(effects.openshell,!protection.blockPrivate);
 if(protection.blockPrivate) assert.ok(run.events.some(e=>e.lane==='openshell'&&e.kind==='result'&&e.text.includes('Permission denied')));
}
console.log('PASS: both paths completed, task checks passed, and disposable runtimes were removed.');
