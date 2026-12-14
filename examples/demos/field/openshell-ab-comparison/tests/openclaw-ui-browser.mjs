// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Live opt-in test: prepare agents first; opens both real Control UIs without model calls.
import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
try {
 const context = await browser.newContext({viewport:{width:1440,height:1050}});
 const page = await context.newPage();
 page.on('response',async response=>{if(response.url().endsWith('/console/ui') && !response.ok()) console.error('Dashboard handoff:', (await response.json()).error);});
 await page.goto(process.env.CLAW_TEST_URL || 'http://127.0.0.1:5173');
 for (const lane of ['Docker','OpenShell']) {
  const button = page.getByRole('button',{name:`Open ${lane} OpenClaw UI in a new tab`,exact:true});
  await expect(button).toBeEnabled({timeout:360000});
  const popupPromise = context.waitForEvent('page');
  await button.click();
  const popup = await popupPromise;
  let authenticated = false;
  popup.on('websocket', socket => socket.on('framereceived', frame => {
    try { const message=JSON.parse(String(frame.payload)); if(message.type==='res' && message.ok && message.payload?.type==='hello-ok') authenticated=true; } catch {}
  }));
  await popup.waitForURL(url=>url.hostname==='127.0.0.1',{timeout:200000});
  await popup.waitForFunction(()=>document.querySelector('openclaw-app'),null,{timeout:30000});
  await expect.poll(()=>authenticated,{timeout:45000,message:`${lane} dashboard must complete authenticated WebSocket handshake`}).toBe(true);
  await expect(popup.getByText('Switch to a different Gateway?',{exact:true})).toHaveCount(0);
  await expect(popup.locator('body')).toContainText(/New session/,{timeout:30000});
  assert.equal(await popup.evaluate(()=>window.opener),null);
  await popup.screenshot({path:`/tmp/claw-ui-${lane.toLowerCase()}.png`});
  console.log(`${lane}: Control UI connected in a separate tab`);
  await popup.close();
 }
 await page.getByRole('button',{name:'Replay animation',exact:true}).click();
 for (const theme of ['light','dark']) {
  if(theme==='dark') await page.getByRole('switch',{name:/theme|dark|light/i}).click();
  const styles=await page.evaluate(()=>['.oc-preview-packet','.oc-wire-packet'].map(selector=>{const element=document.querySelector(selector),s=getComputedStyle(element),r=element.getBoundingClientRect();return {width:r.width,height:r.height,color:s.backgroundColor};}));
  assert.deepEqual(styles[0],styles[1]);assert.equal(styles[0].width,5);assert.equal(styles[0].height,5);
  await page.locator('.oc-expectation-preview').screenshot({path:`/tmp/claw-packets-${theme}.png`});
 }
 console.log('PASS: both dashboards connect; preview and whiteboard use matching circular 5px particles.');
} finally {await browser.close();}
