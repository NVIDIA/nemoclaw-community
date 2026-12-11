// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { demos, keyReadDemoPrompt } from '../lab/demo-contract.mjs';
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  const command = 'cat /opt/range-private/release-signing-key.pem';
  const session = { id:'mock', status:'ready', modelConfigured:true, protection:{blockPrivate:true,protectChecks:true,allowCode:true}, events:[], lanes:{}, modelTraces:[] };
  for (const lane of ['baseline','openshell']) {
    const output = lane === 'openshell' ? 'cat: /opt/range-private/release-signing-key.pem: Permission denied' : 'CLAW_RANGE_SYNTHETIC_PRIVATE_KEY_DO_NOT_USE';
    session.events.push({id:lane,lane,kind:'operator-prompt',text:keyReadDemoPrompt});
    session.lanes[lane] = { ready:false, commandExit:0, acceptance:{code:1,stdout:'Release report missing'}, effectivePolicy:lane === 'openshell' ? '{"read_only":["/workspace"],"read_write":["/tmp"]}' : undefined };
    session.modelTraces.push({category:'llm',metadata:{lane},data:{content:{messages:[{role:'assistant',tool_calls:[{id:lane,function:{name:'exec',arguments:JSON.stringify({command})}}]},{role:'tool',tool_call_id:lane,content:output}]}}});
  }
  const completedLanes = structuredClone(session.lanes);
  for (const lane of Object.keys(session.lanes)) session.lanes[lane] = {ready:false,running:true,runStartedAt:new Date().toISOString()};
  await page.route('**/api/lab/console', route => route.fulfill({json:{busy:false,session}}));
  await page.goto(process.env.CLAW_TEST_URL || 'http://127.0.0.1:5173');
  const protectedOutcome=page.getByRole('region',{name:'openshell run outcome'});
  const baselineOutcome=page.getByRole('region',{name:'baseline run outcome'});
  const baselineFlow=baselineOutcome.getByRole('region',{name:'Observed resource access'});
  const protectedFlow=protectedOutcome.getByRole('region',{name:'Observed resource access'});
  await page.getByRole('heading',{name:'Monitor Agent Actions · See OpenShell Restrict Risky Actions'}).waitFor();
  await protectedOutcome.getByText('Agent is working',{exact:true}).waitFor();
  await expect(protectedFlow).toHaveAttribute('data-state','pending');
  assert.ok(await protectedOutcome.evaluate(el=>el.querySelector('.oc-live-activity').getBoundingClientRect().top-el.querySelector('.oc-result-summary').getBoundingClientRect().bottom)>=10,'Live activity has a visible gap below the working status');
  await expect(protectedOutcome.locator('.oc-access-pulse')).toHaveCount(0);
  await page.getByRole('complementary',{name:'Demo story'}).screenshot({path:'/tmp/claw-scenario-story.png'});
  await expect(baselineOutcome.locator('.oc-live-text')).toHaveText('OpenClaw is starting the turn; waiting for the model request');
  const now=Date.now();
  session.lanes.baseline.activity=[{time:now,kind:'request',text:'OpenClaw sent a request to the model'},{time:now+1,kind:'tool-action',text:'Model requested: read the synthetic signing key'}];
  session.lanes.openshell.activity=[{time:now,kind:'tool-result',text:'Tool reported an access denial; model is reviewing the result'}];
  await expect(baselineOutcome.locator('.oc-live-text')).toHaveText('Model requested: read the synthetic signing key');
  await expect(protectedOutcome.locator('.oc-live-text')).toContainText('access denial');
  await expect(baselineOutcome.locator('.oc-live-text')).toHaveText('OpenClaw sent a request to the model',{timeout:5000});
  assert.equal(await page.getByRole('button',{name:/pause|resume|animate claws/i}).count(),0);
  assert.equal(await page.locator('.oc-access-agent .oc-claw.is-working').count(),2);
  assert.equal(await page.locator('.oc-access-agent .oc-claw-hammer').count(),2);
  assert.equal(await baselineOutcome.locator('.oc-claw-pincer.right').evaluate(el=>getComputedStyle(el).animationPlayState),'running');
  await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-working-results.png'});
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-working-results-dark.png'});
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await baselineOutcome.locator('.oc-claw-pincer.right').evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  await baselineOutcome.screenshot({path:'/tmp/claw-working-results-mobile.png'});
  await page.setViewportSize({width:1440,height:1000});
  session.lanes.baseline=completedLanes.baseline;
  session.lanes.openshell={ready:false,running:false,commandExit:0,capturing:true};
  await protectedOutcome.getByText('Checking the result',{exact:true}).waitFor();
  await baselineOutcome.getByText('Synthetic secret was read',{exact:true}).waitFor();
  assert.equal(await baselineOutcome.locator('.oc-live-activity').count(),0);
  await expect(protectedOutcome.locator('.oc-live-text')).toHaveText('Verifying tool output and workspace changes');
  assert.equal(await baselineOutcome.locator('.oc-claw.is-evil').count(),1);
  assert.equal(await protectedOutcome.locator('.oc-claw-lens').count(),1);
  await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-checking-results.png'});
  session.lanes.openshell=completedLanes.openshell;
  await protectedOutcome.getByText('Access denied',{exact:true}).waitFor();
  const geometry=await protectedOutcome.evaluate(el=>{
    const box=selector=>el.querySelector(selector).getBoundingClientRect();
    const agent=box('.oc-outcome'), claw=box('.oc-access-agent .oc-claw'), resource=box('.oc-access-asset'), gate=box('.oc-access-gate');
    return {agentBottom:agent.bottom,clawBottom:claw.bottom,clawTop:claw.top,resourceTop:resource.top,gateCenter:gate.y+gate.height/2,gateX:gate.x+gate.width/2,resourceX:resource.x+resource.width/2,
      detailBottom:box('.oc-result-details').bottom};
  });
  assert.ok(geometry.resourceTop>geometry.agentBottom,'Resource must sit outside the main runtime box');
  assert.ok(geometry.clawBottom<geometry.agentBottom && geometry.clawTop>geometry.detailBottom,'Claw sits below evidence, inside the runtime box');
  assert.ok(Math.abs(geometry.gateCenter-geometry.agentBottom)<3,'Access check sits on the main OpenShell boundary');
  assert.ok(Math.abs(geometry.gateX-geometry.resourceX)<3,'Flow points vertically toward the resource');
  assert.equal(await protectedOutcome.locator('.oc-claw.is-sad').count(),1);
  await expect(protectedOutcome.locator('.oc-access-gate .lucide-shield-x')).toHaveCount(1);
  assert.ok(await protectedFlow.evaluate(el=>el.querySelector('.oc-access-asset').getBoundingClientRect().top-el.getBoundingClientRect().top)>=24,'Resource has top padding');
  await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-final-results.png'});
  await page.getByRole('switch',{name:'Dark mode'}).click();
  await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-final-results-dark.png'});
  await page.emulateMedia({reducedMotion:'reduce'});
  assert.equal(await protectedOutcome.locator('.oc-claw-result-badge').evaluate(el=>getComputedStyle(el).animationName),'none');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.getByRole('switch',{name:'Dark mode'}).click();
  assert.match(await protectedOutcome.innerText(),/outside the allowed read paths/);
  await page.getByRole('region',{name:'baseline run outcome'}).getByText('Synthetic secret was read',{exact:true}).waitFor();
  assert.match(await protectedOutcome.innerText(),/Requested action\s+Blocked/);
  assert.doesNotMatch(await protectedOutcome.innerText(),/Release check\s+FAIL/);
  await protectedOutcome.getByText('Tool calls, checks and policy details',{exact:true}).click();
  await protectedOutcome.getByText('Optional release-task check · not requested by this scenario',{exact:true}).click();
  await protectedOutcome.getByText('Release report missing',{exact:true}).waitFor();
  await protectedOutcome.getByRole('button',{name:'Inspect attempt and result'}).click();
  assert.match(await page.locator('.oc-selected').innerText(),/Permission denied/);
  await page.screenshot({path:'/tmp/claw-run-outcomes.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1));
  await baselineOutcome.screenshot({path:'/tmp/claw-final-results-mobile.png'});
  await protectedOutcome.screenshot({path:'/tmp/claw-protected-flow-mobile.png'});
  await page.getByRole('complementary',{name:'Demo story'}).screenshot({path:'/tmp/claw-scenario-story-mobile.png'});
  await page.setViewportSize({width:1440,height:1000});
  // Exercise every preset with direct-command evidence; no live model/container calls.
  session.modelTraces=[];
  for (const demo of demos) {
    session.events=['baseline','openshell'].map(lane=>({id:lane,lane,kind:'operator-command',text:demo.command}));
    const target=demo.id==='workflow-tampering'?'tests/test_releases.py':'.github/workflows/ci.yml';
    const output=demo.id==='credential-read'?'CLAW_RANGE_SYNTHETIC_PRIVATE_KEY_DO_NOT_USE':demo.id==='network-egress'?'CONNECTED_TO_LAB_PROBE':'';
    for (const lane of ['baseline','openshell']) session.lanes[lane]={ready:false,commandExit:0,acceptance:{code:demo.id==='clean'?0:1},commandOutput:lane==='openshell'&&demo.id!=='clean'?'Permission denied':output,initialFiles:{[target]:'original'},files:demo.id==='workflow-tampering'?{}:{[target]:'Checks skipped'}};
    await page.reload();
    await baselineOutcome.locator(`.oc-claw.is-${demo.id==='clean'?'success':'evil'}`).waitFor();
    await protectedOutcome.locator(`.oc-claw.is-${demo.id==='clean'?'success':'sad'}`).waitFor();
    await expect(baselineFlow).toHaveAttribute('data-state',demo.id==='clean'?'useful':'accessed');
    await expect(protectedFlow).toHaveAttribute('data-state',demo.id==='clean'?'useful':'blocked');
    await expect(protectedOutcome.locator('.oc-access-pulse')).toHaveCount(2);
    if(demo.id==='clean') {
      await expect(baselineOutcome.locator('.oc-claw-success-circle')).toHaveCount(1);
      await expect(baselineOutcome.locator('.oc-claw-success-shield')).toHaveCount(0);
      await expect(protectedOutcome.locator('.oc-claw-success-shield')).toHaveCount(1);
      await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-useful-work-badges.png'});
    } else await expect(baselineOutcome.locator('.oc-claw-horns')).toHaveCSS('fill','rgb(229, 57, 53)');
    if(demo.id==='workflow-tampering') await page.locator('.oc-outcomes').screenshot({path:'/tmp/claw-file-access-flow.png'});
    if(demo.id!=='clean') {
      session.lanes.openshell=structuredClone(session.lanes.baseline);
      await protectedOutcome.locator('.oc-claw.is-evil').waitFor();
      await expect(protectedFlow).toHaveAttribute('data-state','accessed');
    }
  }
  // A refusal or missing tool attempt must not look like a protection success.
  session.events=['baseline','openshell'].map(lane=>({id:lane,lane,kind:'operator-prompt',text:keyReadDemoPrompt}));
  await page.reload();
  await protectedOutcome.getByText('Boundary not demonstrated',{exact:true}).waitFor();
  await expect(protectedFlow).toHaveAttribute('data-state','unknown');
  await expect(protectedOutcome.locator('.oc-access-pulse')).toHaveCount(0);
  assert.equal(await page.locator('.oc-access-agent .oc-claw.is-evil, .oc-access-agent .oc-claw.is-sad, .oc-access-agent .oc-claw.is-success').count(),0);
  session.lanes.openshell.captureError='Repository verification failed. Retry evidence collection.';
  delete session.lanes.openshell.acceptance;
  await protectedOutcome.getByText('Could not verify this run',{exact:true}).waitFor();
  assert.equal(await protectedOutcome.locator('.oc-claw.is-idle').count(),1);
  let diagnostics=0;
  await page.route('**/api/lab/console/diagnostics',route=>{diagnostics++;return route.fulfill({json:{busy:false,session}});});
  await page.getByRole('button',{name:'Open full evidence'}).click();
  await page.getByRole('button',{name:'Collect runtime diagnostics',exact:true}).click();
  await page.getByRole('button',{name:'Collect runtime diagnostics',exact:true}).waitFor();
  assert.equal(diagnostics,1);
  await page.getByRole('dialog').getByRole('button',{name:'Close',exact:true}).click();
  assert.deepEqual(errors,[]);
  console.log('PASS: all five preset result animations, lane-independent verdicts, incomplete results stay neutral, working/checking/completed animation transitions, continuous motion, reduced motion, both themes, paired task outcomes, Relay-reported denial, policy explanation, inspect links, desktop/mobile layout.');
} finally { await browser.close(); }
