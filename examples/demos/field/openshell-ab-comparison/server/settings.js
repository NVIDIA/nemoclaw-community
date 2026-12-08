// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { mkdir, readFile, writeFile, rename, chmod } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { providers, validateModelConfig } from '../shared/providers.js';
import { configureAgent, rangeAgentBusy } from './agent.js';
import { fetchModelCatalog } from './model-catalog.js';
export class SettingsStore {
  constructor(path) { this.path = path; this.state = { active: null, profiles: {} }; }
  async load(fallback = {}) {
    try { this.state = JSON.parse(await readFile(this.path, 'utf8')); }
    catch (error) {
      if (error.code !== 'ENOENT') throw new Error('Could not read saved model settings. Repair or remove .lab-state/model-settings.json.');
      if (fallback.baseUrl && fallback.model) {
        const preset = providers.find(item => item.baseUrl === fallback.baseUrl.replace(/\/$/, ''));
        const profile = validateModelConfig({ ...fallback, provider: preset?.id || 'custom', apiKey: fallback.apiKey || '' });
        this.state = { active: profile.provider, profiles: { [profile.provider]: profile } };
      }
    }
    if (!this.state.profiles || typeof this.state.profiles !== 'object') throw new Error('Invalid saved model settings.');
    for (const [id, profile] of Object.entries(this.state.profiles)) {
      if (id !== profile.provider) throw new Error('Invalid saved provider profile.');
      validateModelConfig(profile);
    }
    return this.publicState();
  }
  current() { return this.state.profiles[this.state.active] || { baseUrl: '', model: '', apiKey: '' }; }
  publicState() {
    return { active: this.state.active, profiles: Object.fromEntries(Object.entries(this.state.profiles).map(([id, value]) => [id, { provider: value.provider, baseUrl: value.baseUrl, model: value.model, tokenParameter: value.tokenParameter, hasKey: !!value.apiKey }])) };
  }
  async update(body) {
    const next = structuredClone(this.state);
    if (!providers.some(item => item.id === body.provider)) throw new Error('Unknown provider.');
    if (body.action === 'remove') {
      delete next.profiles[body.provider];
      if (next.active === body.provider) next.active = null;
    } else {
      const old = next.profiles[body.provider];
      // An omitted/blank key preserves only this profile's key, and only at the same endpoint.
      const sameEndpoint = old?.baseUrl === body.baseUrl?.replace(/\/$/, '');
      const key = body.clearKey ? '' : body.apiKey || (sameEndpoint ? old?.apiKey : '') || '';
      const profile = validateModelConfig({ ...body, apiKey: key });
      next.profiles[body.provider] = profile;
      next.active = body.provider;
    }
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
    const temporary = this.path + '.tmp';
    await writeFile(temporary, JSON.stringify(next, null, 2), { mode: 0o600 });
    await chmod(temporary, 0o600);
    await rename(temporary, this.path);
    this.state = next;
    return this.publicState();
  }
}
const store = new SettingsStore(resolve('.lab-state/model-settings.json'));
let revision = 0;
export function runtimeModelRevision() { return revision; }
export async function initializeSettings(fallback) { await store.load(fallback); configureAgent(store.current()); }
export function modelSettings() { return store.publicState(); }
export function listProviderModels(body) { return fetchModelCatalog(body, store.state.profiles); }
// Server-only: never serialize this object into an API response.
export function runtimeModelSettings() { return { ...store.current() }; }
export async function saveModelSettings(body) {
  if (rangeAgentBusy()) throw new Error('Stop the active run before changing model settings.');
  const result = await store.update(body);
  revision++;
  configureAgent(store.current());
  return result;
}
