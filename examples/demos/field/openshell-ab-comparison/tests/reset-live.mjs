// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { access } from 'node:fs/promises';
import { agentState, startAgent, resetAgent, configureAgent } from '../server/agent.js';
import { prepareRange } from '../server/range.js';
import { protectionDefaults } from '../shared/range-policy.js';
configureAgent({baseUrl:'http://localhost:8000/v1',model:'unused-reset-test',apiKey:'unused'});
const first=await prepareRange({scenario:'clean'});
await startAgent({scenario:'clean',mode:'replay',lane:'both',protection:protectionDefaults});
const id=agentState().run.id;
const reset=await resetAgent();
assert.equal(reset.run,null);assert.deepEqual(reset.history,[]);assert.equal(reset.config.configured,true);
assert.equal(reset.experiment.scenario.id,'clean');assert.notEqual(reset.experiment.directory,first.directory);
await access(`.lab-state/agent-${id}.json`);
await startAgent({scenario:'clean',mode:'replay',lane:'both',protection:protectionDefaults});
while(agentState().run.status==='running')await new Promise(r=>setTimeout(r,200));
assert.equal(agentState().run.status,'completed');assert.equal(agentState().run.policyRevision,1);
for(const lane of Object.values(agentState().run.lanes))assert.equal(lane.cleanup.code,0);
const second=await resetAgent();assert.equal(second.run,null);assert.deepEqual(second.history,[]);
console.log('PASS: active-run reset waits for completion, fresh checkouts, saved transcript retained, model preserved, next run succeeds, idle reset.');
