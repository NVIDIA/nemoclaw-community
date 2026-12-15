// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
const browser = await chromium.launch({ headless: true, ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
let saved = { active: 'openai', profiles: { openai: { provider: 'openai', baseUrl: 'https://api.openai.com/v1', model: 'existing-model', tokenParameter: 'max_completion_tokens', hasKey: true } } };
let listings = [], fail = false, configured = false;
const errors = []; page.on('pageerror', e => errors.push(e.message));
await page.route('**/api/lab/**', async route => {
  const path = new URL(route.request().url()).pathname.replace('/api/lab/', '');
  let value = {};
  if (path === 'settings') {
    if (route.request().method() === 'POST') {
      const body = route.request().postDataJSON();
      saved = { active: body.provider, profiles: { ...saved.profiles, [body.provider]: { ...body, apiKey: undefined, hasKey: true } } };
    }
    value = saved;
  } else if (path === 'models') {
    listings.push(route.request().postDataJSON());
    if (fail) { await route.fulfill({ status: 400, json: { error: 'Model discovery failed (HTTP 401).' } }); return; }
    value = { models: ['existing-model', 'gpt-6.2-sol', 'tool-model'] };
  } else if (path === 'agent') value = { config: { configured }, history: [], run: null };
  else if (path === 'readiness') value = { ready: true, checks: [] };
  else if (path === 'range') value = { files: {} };
  else if (path === 'console') value = { session: null, busy: false };
  await route.fulfill({ json: value });
});
try {
  await page.goto('http://127.0.0.1:5173');
  // Cached is the default so the demo works without internet or a model.
  await expect(page.getByText('Configure a model for OpenClaw', { exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Launch & configure agents' })).toBeEnabled();
  await page.getByText('Run settings', { exact: true }).click();
  await expect(page.getByRole('button', { name: 'Cached OpenClaw Agent', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.oc-prompt-editor')).toContainText('runs this recorded tool action directly in both containers, without asking a model.');
  await page.getByRole('button', { name: 'Live OpenClaw Agent', exact: true }).click();
  await expect(page.getByText('Configure a model for OpenClaw', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Launch & configure agents' })).toBeDisabled();
  await page.getByRole('button', { name: 'Settings', exact: true }).click();
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('existing-model');
  assert.equal(listings.at(-1).apiKey, '');
  await expect(page.getByText('3 models returned', { exact: true })).toBeVisible();
  await page.getByLabel('Search models', { exact: true }).fill('tool');
  await expect(page.getByLabel('Available models', { exact: true }).locator('option')).toHaveCount(3);
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('existing-model');
  await page.getByLabel('Available models', { exact: true }).selectOption('tool-model');
  await page.getByLabel('Search models', { exact: true }).fill('');
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('tool-model');
  await page.getByRole('button', { name: 'Save settings', exact: true }).click();
  await expect(page.getByText('Settings saved and active.', { exact: false })).toBeVisible();
  assert.equal(saved.profiles.openai.model, 'tool-model');
  await page.getByLabel('Provider', { exact: true }).selectOption('openrouter');
  await expect(page.getByLabel('Available models', { exact: true })).toBeDisabled();
  await page.getByLabel('API key', { exact: true }).fill('draft-fixture-key');
  await page.getByRole('button', { name: 'Load models', exact: true }).click();
  await expect(page.getByLabel('Available models', { exact: true })).toBeEnabled();
  assert.equal(listings.at(-1).apiKey, 'draft-fixture-key');
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('existing-model', { message: 'An empty model defaults to the first listed model' });
  assert.equal(saved.profiles.openrouter, undefined, 'Discovery must not save a draft');
  fail = true;
  await page.getByRole('button', { name: 'Refresh models', exact: true }).click();
  await expect(page.getByText('Model discovery failed (HTTP 401).', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('existing-model');
  await expect(page.getByLabel('Model ID', { exact: true })).toHaveCount(0);
  fail = false;
  await page.getByLabel('Provider', { exact: true }).selectOption('nvidia-inference');
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('nvidia/nvidia/nemotron-3.5-super-vl');
  await page.getByLabel('API key', { exact: true }).fill('draft-fixture-key');
  await expect(page.getByLabel('Available models', { exact: true })).toBeEnabled();
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('nvidia/nvidia/nemotron-3.5-super-vl', { message: 'Listing must not replace the NVIDIA Inference default' });
  await page.getByLabel('Provider', { exact: true }).selectOption('nvidia-build');
  await page.getByLabel('API key', { exact: true }).fill('draft-fixture-key');
  await expect(page.getByLabel('Available models', { exact: true })).toBeEnabled();
  assert.equal(listings.at(-1).baseUrl, 'https://integrate.api.nvidia.com/v1');
  assert.equal(await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }).includes('draft-fixture-key')), false);
  await page.screenshot({ path: '/tmp/claw-model-picker.png', fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  await page.screenshot({ path: '/tmp/claw-model-picker-mobile.png', fullPage: true });
  saved.profiles.openai.model = '';
  await page.reload();
  await expect(page.getByLabel('Available models', { exact: true })).toHaveValue('gpt-6.2-sol');
  assert.deepEqual(errors, []);
  console.log('PASS: Cached default, Live no-key gating; saved and draft key discovery, OpenAI preferred, first-listed and NVIDIA Inference model defaults, select/save, provider changes, error preserves selection, no browser key storage, mobile layout.');
} finally { await browser.close(); }
