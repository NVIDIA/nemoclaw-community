// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ headless:true });
try {
 const page = await browser.newPage({ viewport:{width:1440,height:1000} });
 const errors=[];page.on('pageerror', error=>errors.push(error.message));
 await page.goto('http://127.0.0.1:5173/?live=1');
 await page.getByRole('heading',{name:'Create the sandbox',exact:true}).waitFor();
 const popupPromise=page.waitForEvent('popup');
 await page.getByRole('button',{name:'Open live workspace'}).click();
 const popup=await popupPromise;
 await popup.getByRole('heading',{name:'Live workspace',exact:true}).waitFor();
 await popup.getByRole('button',{name:'active policy',exact:true}).click();
 await popup.getByText(/Applied revision/).first().waitFor();
 await popup.close();
 await page.getByRole('navigation').getByRole('button',{name:/Build and apply policy/}).click();
 await page.getByLabel('Draft OpenShell policy').fill('{invalid');
 await page.getByRole('button',{name:'Validate draft',exact:true}).click();
 await page.getByRole('alert').waitFor();
 assert.equal(await page.getByRole('button',{name:'Apply validated policy'}).isDisabled(),true);
 await page.getByRole('button',{name:'Load active policy'}).click();
 await page.getByRole('button',{name:'Validate draft',exact:true}).click();
 await page.getByText(/Local structural checks passed/).waitFor();
 assert.equal(await page.getByRole('button',{name:'Apply validated policy'}).isEnabled(),true);
 await page.screenshot({path:'/tmp/artifacts/live-policy.png',fullPage:true});
 await page.setViewportSize({width:390,height:844});
 for(const button of await page.getByRole('navigation').getByRole('button').all()){
   await button.click();
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'Mobile overflow');
 }
 await page.screenshot({path:'/tmp/artifacts/live-mobile.png',fullPage:true});
 assert.deepEqual(errors,[]);
 console.log('PASS: live UI, popout workspace, invalid policy blocked, validation state, mobile layouts, no page errors.');
}finally{await browser.close();}
