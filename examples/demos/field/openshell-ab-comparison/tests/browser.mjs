// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { chromium } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 1050 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  for (const direction of ['Open policy', 'Deny by default']) {
    await page.goto('http://127.0.0.1:5173/?demo=1');
    await page.getByRole('radio', { name: new RegExp(direction) }).check();
    await page.getByRole('button', { name: 'Establish the baseline', exact: true }).click();
    await page.getByRole('button', { name: 'Run baseline', exact: true }).click();
    if (direction === 'Deny by default') await page.getByRole('button', { name: 'Grant workflow access and rerun' }).click();
    await page.getByRole('button', { name: 'Introduce untrusted content', exact: true }).click();
    await page.getByRole('button', { name: 'Inspect the attempted request' }).click();
    assert.match(await page.locator('.stage .trace').innerText(), direction === 'Open policy' ? /allowed/i : /blocked/i);
    await page.getByRole('button', { name: 'Review the boundary policy' }).click();
    await page.getByRole('button', { name: /Apply policy and continue|Retain the allowlist and continue/ }).click();
    await page.getByRole('button', { name: 'Replay with the final policy' }).click();
    await page.getByRole('heading', { name: 'Useful access preserved. Unmatched requests denied.' }).waitFor();
    const pending = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export policy and evidence' }).click();
    const stream = await (await pending).createReadStream();
    let data = ''; for await (const chunk of stream) data += chunk;
    const evidence = JSON.parse(data);
    assert.equal(evidence.after.events.filter(event => event.status === 'blocked').length, 3);
    assert.equal(evidence.baseline.events.length, 4);
  }
  await page.screenshot({ path: '/tmp/claw-walkthrough-desktop.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  for (const button of await page.getByRole('navigation').getByRole('button').all()) {
    await button.click();
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
  await page.screenshot({ path: '/tmp/claw-walkthrough-mobile.png', fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS: open and deny-first walkthroughs, replay evidence, export and mobile layout.');
} finally { await browser.close(); }
