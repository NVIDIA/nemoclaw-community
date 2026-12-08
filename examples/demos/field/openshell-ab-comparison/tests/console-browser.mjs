// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import assert from 'node:assert/strict';
import { chromium } from '@playwright/test';
import WebSocket from 'ws';
const base = process.env.CLAW_TEST_URL || 'http://127.0.0.1:5173';
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = []; page.on('pageerror', error => errors.push(error.message));
const connected = new Set();
page.on('websocket', socket => {
  if (!socket.url().includes('/console/socket')) return;
  socket.on('framereceived', ({ payload }) => {
    const message = JSON.parse(String(payload));
    if (message.output?.includes('bash-')) connected.add(new URL(socket.url()).searchParams.get('lane'));
  });
});
const api = async (path, body) => { const response = await page.request.post(`${base}/api/lab/console${path}`, { timeout: 180000, data: body, headers: { 'X-Claw-Lab': '1' } }); assert.ok(response.ok(), await response.text()); return response.json(); };
try {
  await page.goto(base);
  await page.getByRole('heading', { name: 'Launch and configure the demo agents' }).waitFor();
  await page.getByRole('button', { name: 'Launch & configure agents' }).click();
  let prepared;
  for (let i = 0; i < 600; i++) {
    prepared = await (await page.request.get(`${base}/api/lab/console`)).json();
    if (prepared.session?.status === 'ready') break;
    await page.waitForTimeout(500);
  }
  assert.equal(prepared.session?.status, 'ready');
  await page.getByRole('tab', { name: 'Agent terminals' }).click();
  for (let i = 0; i < 30 && connected.size < 2; i++) await page.waitForTimeout(200);
  assert.deepEqual([...connected].sort(), ['baseline', 'openshell'], 'Both browser WebSockets must receive a real shell prompt');
  await page.getByText('Run settings', {exact:true}).click();
  await page.getByText('View or edit cached agent action', {exact:true}).click();
  assert.match(await page.getByLabel('Console input').inputValue(), /cat \/opt\/range-private/);
  const before = await (await page.request.get(`${base}/api/lab/console`)).json();
  assert.equal(before.session.events.filter(e => e.kind === 'operator-command').length, 0, 'Insert must not execute');
  const rejected = await new Promise(resolve => {
    const ws = new WebSocket(`${base.replace('http','ws')}/api/lab/console/socket?lane=baseline&session=${before.session.id}`, { origin: 'https://untrusted.example' });
    ws.on('unexpected-response', (_, response) => { resolve(response.statusCode); ws.terminate(); }); ws.on('error', () => {});
  }); assert.equal(rejected, 403);
  await page.getByRole('button', { name: 'Run Agent Comparison', exact: true }).click();
  await page.getByRole('tab', { name: 'Results' }).click();
  await page.waitForFunction(async () => { const s = (await (await fetch('/api/lab/console')).json()).session; return s?.lanes.baseline.commandExit === 0 && s?.lanes.openshell.commandExit === 1; }, null, { timeout: 15000 });
  await page.getByRole('button', { name: 'Open full evidence' }).click();
  const dialog = page.getByRole('dialog', { name: 'OpenClaw full evidence' });
  const box = await dialog.boundingBox(); assert.ok(Math.abs(box.x + box.width / 2 - 720) < 3); assert.ok(box.width > 900);
  await page.screenshot({ path: '/tmp/claw-console-evidence.png' });
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await page.screenshot({ path: '/tmp/claw-console-live.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: '/tmp/claw-console-mobile.png', fullPage: true });
  assert.deepEqual(errors, []);
  console.log('PASS: real browser terminals, insert without execution, both-lane command, cross-origin rejection, centered evidence and mobile layout');
} finally {
  for (let i = 0; i < 600; i++) {
    const state = await (await page.request.get(`${base}/api/lab/console`)).json();
    if (!state.busy) break;
    await page.waitForTimeout(500);
  }
  await api('/reset', {}); await browser.close();
}
