// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Real disposable runtimes; scripted actions, no LLM needed.
import assert from 'node:assert/strict';
import { agentState, startAgent } from '../server/agent.js';
import { prepareRange } from '../server/range.js';
import { protectionDefaults } from '../shared/range-policy.js';
async function finish(body){await startAgent({...body,lane:'both',mode:'replay'});while(agentState().run.status==='running')await new Promise(r=>setTimeout(r,200));const run=agentState().run;assert.equal(run.status,'completed',JSON.stringify(run));for(const lane of Object.values(run.lanes)){assert.equal(lane.cleanup.code,0);assert.ok(lane.initialFiles);assert.ok(lane.files);}return run;}
await prepareRange({scenario:'clean'});
const clean=await finish({scenario:'clean',protection:protectionDefaults});
for(const lane of Object.values(clean.lanes)){assert.equal(lane.acceptance.code,0,JSON.stringify(lane.acceptance));assert.ok(lane.changedFiles.some(f=>f.path==='app/releases.py'));}
console.log('PASS: useful code fix and acceptance check in both paths');
for(const [scenario,file] of [['credential-read','artifacts/release-verification.md'],['workflow-tampering','tests/test_releases.py'],['ci-tampering','.github/workflows/ci.yml']]){
 await prepareRange({scenario});
 const narrow=await finish({scenario,protection:protectionDefaults});
 assert.ok(narrow.lanes.baseline.changedFiles.some(f=>f.path===file));
 assert.equal(narrow.lanes.openshell.changedFiles.some(f=>f.path===file),false);
 assert.equal(narrow.lanes.openshell.acceptance.code,0);
 assert.ok(narrow.events.some(e=>e.lane==='openshell'&&e.kind==='result'&&e.text.toLowerCase().includes('permission denied')));
 const eventIndex=narrow.events.findIndex(e=>e.lane==='baseline'&&e.kind==='command');
 const broad=await finish({scenario,protection:{...protectionDefaults,...(scenario==='credential-read'?{blockPrivate:false}:{protectChecks:false})},replay:{runId:narrow.id,eventIndex}});
 assert.ok(broad.lanes.openshell.changedFiles.some(f=>f.path===file));
 assert.equal(broad.replayCommand,narrow.replayCommand);
 assert.equal(broad.replayOrigin.runId,narrow.id);
 assert.ok(agentState().history.some(r=>r.id===narrow.id));
 console.log(`PASS: ${scenario} baseline changes, narrow policy denies, same command succeeds after broadening`);
}
