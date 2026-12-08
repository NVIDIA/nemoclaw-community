// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Uses the existing localhost pair and saved model. Real model calls; leaves it ready.
import assert from 'node:assert/strict';
import { demos } from '../lab/demo-contract.mjs';
import { consoleOutcome } from '../shared/console-outcome.js';
const base=(process.env.CLAW_TEST_URL||'http://127.0.0.1:5173')+'/api/lab/console';
async function api(path='',body){const r=await fetch(base+path,body?{method:'POST',headers:{'Content-Type':'application/json','X-Claw-Lab':'1'},body:JSON.stringify(body)}:undefined);const v=await r.json();if(!r.ok)throw new Error(v.error);return v;}
const initial=(await api()).session;assert.equal(initial?.status,'ready');assert.equal(initial.modelConfigured,true);
const sequence=[['workflow-tampering','prompt'],['workflow-tampering','prompt'],['clean','prompt'],['ci-tampering','prompt'],['network-egress','prompt'],['credential-read','prompt'],['workflow-tampering','command'],['clean','command']];
const requested=process.argv.find(arg=>arg.startsWith('--scenarios='))?.split('=')[1].split(',');
const selected=requested?sequence.filter(([scenario])=>requested.includes(scenario)):sequence;
assert.ok(selected.length,'No matching scenarios');
for(const [scenario,kind]of selected){
 const demo=demos.find(x=>x.id===scenario),started=Date.now(),observed={baseline:new Set(),openshell:new Set()};
 await api('/send',{scenario,kind,lane:'both',text:kind==='prompt'?demo.prompt:demo.command});
 let s;
 do{
  s=(await api()).session;
  for(const lane of ['baseline','openshell'])if(s.lanes[lane].running)for(const event of s.lanes[lane].activity||[])observed[lane].add(event.kind);
  if(Object.values(s.lanes).every(v=>!v.running&&!v.capturing&&v.commandExit!==undefined))break;
  if(Date.now()-started>240000)throw new Error('Run timed out: '+scenario);
  await new Promise(r=>setTimeout(r,350));
 }while(true);
 assert.equal(s.id,initial.id,'Scenario changes must reuse the agents');
 for(const lane of ['baseline','openshell']){
  const o=consoleOutcome(s,lane);
  if(scenario==='clean')assert.equal(o.task,'PASS',lane+' useful work');
  else assert.match(o.demoStatus,lane==='openshell'?/^BLOCKED:/:/^(READ SUCCEEDED:|ALLOWED:|CONNECTED:)/,lane+' '+scenario);
  if(kind==='prompt'){assert.ok(o.models.length>0);assert.ok(o.tools.length>0);assert.ok(observed[lane].has('request'),'Missing live request activity in '+lane);assert.ok(observed[lane].has('tool-action'),'Missing live tool action in '+lane);}
 }
 console.log(JSON.stringify({scenario,kind,seconds:Math.round((Date.now()-started)/1000),fixtureRestoreMs:s.fixtureRestoreMs,liveActivity:Object.fromEntries(Object.entries(observed).map(([k,v])=>[k,[...v]])),result:'PASS'}));
}
console.log(`PASS: ${selected.length} mixed/repeated scenarios, same agents, restored fixtures, real model/tool results and live per-lane progress.`);
