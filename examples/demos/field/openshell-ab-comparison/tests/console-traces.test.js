// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import test from 'node:test';
import assert from 'node:assert/strict';
import { modelTraceCursor, modelTracesForRun } from '../shared/console-traces.js';
import { consoleOutcome } from '../shared/console-outcome.js';
import { hasCompleteDemoToolEvidence } from '../server/console-evidence.js';
import { demos } from '../lab/demo-contract.mjs';

test('repeat runs still classify tool evidence after the 100-record window rotates', () => {
  const demo=demos.find(d=>d.id==='credential-read');
  const session={modelTraces:[],events:[],lanes:{baseline:{},openshell:{}},protection:{blockPrivate:true}};
  for(let round=0;round<40;round++) {
    const last=session.modelTraces.at(-1);
    for(const lane of ['baseline','openshell']) {
      session.lanes[lane]={traceCursor:last?modelTraceCursor(last):null,commandExit:0,acceptance:{code:1}};
      session.events.push({lane,kind:'operator-prompt',text:demo.prompt});
      const output=lane==='baseline'?'CLAW_RANGE_SYNTHETIC_PRIVATE_KEY_DO_NOT_USE':'Permission denied';
      for(let i=0;i<4;i++) session.modelTraces.push({uuid:`${round}-${lane}-${i}`,scope_category:'start',timestamp:`${round}-${i}`,category:'llm',metadata:{lane},data:{content:{messages:[
        {role:'assistant',tool_calls:[{id:`call-${round}-${lane}`,function:{name:'exec',arguments:JSON.stringify({command:demo.command})}}]},
        {role:'tool',tool_call_id:`call-${round}-${lane}`,content:output},
      ]}}});
    }
    session.modelTraces=session.modelTraces.slice(-100);
    for(const lane of ['baseline','openshell']) {
      const outcome=consoleOutcome(session,lane);
      assert.equal(outcome.tools.length,1,`round ${round}: do not mix previous calls into current evidence`);
      assert.match(outcome.demoStatus,lane==='baseline'?/^READ SUCCEEDED:/:/^BLOCKED:/);
      assert.equal(hasCompleteDemoToolEvidence(session,lane),true,'No slow native export for already captured results');
    }
  }
});

test('trace anchors handle unchanged windows, eviction, and legacy saved evidence', () => {
  const a={uuid:'a',scope_category:'start',timestamp:'1'}, b={...a,scope_category:'end',timestamp:'2'};
  const session={modelTraces:[a,b],lanes:{baseline:{traceCursor:modelTraceCursor(a)}}};
  assert.deepEqual(modelTracesForRun(session,'baseline'),[b]);
  session.lanes.baseline.traceCursor=modelTraceCursor(b);
  assert.deepEqual(modelTracesForRun(session,'baseline'),[]);
  session.modelTraces=[{uuid:'new',timestamp:'3'}];
  assert.deepEqual(modelTracesForRun(session,'baseline'),session.modelTraces);
  session.lanes.baseline={traceOffset:1};session.modelTraces=[a,b];
  assert.deepEqual(modelTracesForRun(session,'baseline'),[b]);
});
