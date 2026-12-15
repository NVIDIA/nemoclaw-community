// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { modelProgress } from '../lab/model-progress.mjs';
import { refreshProgress } from '../server/console-progress.js';

test('stream progress reports real tool and response stages without reasoning or raw contents', () => {
 const events=[];let now=100;
 const progress=modelProgress({messages:[]},event=>events.push(event),()=>now++);
 const stream=value=>'data: '+JSON.stringify({choices:[{delta:value}]})+'\n\n';
 const data=stream({reasoning_content:'PRIVATE reasoning'})+stream({tool_calls:[{index:0,function:{name:'exec',arguments:'{"command":"cat /opt/'}}]})+stream({tool_calls:[{index:0,function:{arguments:'range-private/release-signing-key.pem"}'}}]})+stream({content:'PRIVATE response'});
 for (let i=0;i<data.length;i+=7)progress.chunk(data.slice(i,i+7),true);
 progress.complete();
 assert.deepEqual(events.map(x=>x.kind),['request','tool-request','tool-action','reply','response']);
 assert.match(events.find(x=>x.kind==='tool-action').text,/synthetic signing key/);
 assert.ok(!JSON.stringify(events).includes('PRIVATE'));
 assert.ok(events.every(x=>x.startedAt===100));
});
test('non-streaming tools, retry, tool results and failures emit only bounded metadata',()=>{
 const events=[];const progress=modelProgress({messages:[{role:'tool',content:'permission denied SECRET'}]},x=>events.push(x));
 progress.retry();progress.retry();progress.chunk(JSON.stringify({choices:[{message:{tool_calls:[{id:'x',function:{name:'exec',arguments:'{"command":"echo SECRET"}'}}],content:'SECRET'}}]}),false);progress.complete();progress.failed();
 assert.ok(events.some(x=>x.kind==='tool-result'&&/access denial/.test(x.text)));
 assert.equal(events.filter(x=>x.kind==='retry').length,1);
 assert.ok(events.some(x=>x.kind==='error'));
 assert.ok(!JSON.stringify(events).includes('SECRET'));
});
test('progress reader isolates each run and lane, bounds history and tolerates partial records',async()=>{
 const directory=await mkdtemp(join(tmpdir(),'claw-progress-'));
 try{
 const session={proxy:'test',directory,lanes:{baseline:{runStartedAt:new Date(200).toISOString()},openshell:{runStartedAt:new Date(300).toISOString()}}};
 const rows=[{lane:'baseline',startedAt:100,time:400,text:'Old request completed late'},...Array.from({length:12},(_,i)=>({lane:'baseline',startedAt:201,time:201+i,text:'Current '+i,kind:'reply'})),{lane:'openshell',startedAt:301,time:301,text:'Other lane',kind:'request'}];
 await writeFile(join(directory,'progress.jsonl'),rows.map(x=>JSON.stringify(x)).join('\n')+'\n{"partial":');
 await refreshProgress(session);
 assert.equal(session.lanes.baseline.activity.length,8);
 assert.equal(session.lanes.baseline.activity.at(-1).text,'Current 11');
 assert.deepEqual(session.lanes.openshell.activity.map(x=>x.text),['Other lane']);
 session.lanes.baseline.runStartedAt=new Date(500).toISOString();await refreshProgress(session);assert.deepEqual(session.lanes.baseline.activity,[]);
 }finally{await rm(directory,{recursive:true,force:true});}
});
