// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import { Save, CheckCircle, RefreshCw, ArrowUpRight, Trash2, KeyRound } from 'lucide-react';
import { providers } from '../shared/providers';
import ModelPicker from './ModelPicker';

async function request(path, body) {
  const response = await fetch(`/api/lab/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Claw-Lab': '1' }, body: JSON.stringify(body) } : undefined);
  const result = await response.json();
  if (!response.ok) throw new Error(result.error || 'Request failed.');
  return result;
}
export function Readiness({ value, onRefresh, pending }) {
  return <section className="cl-settings-card"><div className="cl-settings-heading"><div><h2>Runtime readiness</h2><p>Model access and sandbox execution are separate requirements.</p></div><button disabled={pending} onClick={onRefresh}><RefreshCw size={15}/>{pending ? 'Checking…' : 'Recheck'}</button></div>
    {!value ? <p>Checking local prerequisites…</p> : <><p className={value.ready ? 'cl-notice' : 'cl-inline-note'}>{value.ready ? 'Prerequisites detected. Rehearse a run to verify actual enforcement.' : 'Live agent and command replay need the setup below. The simulation is available now.'}</p><ul className="cl-readiness-list">{value.checks.map(check => <li key={check.name}><span className={check.ok ? 'ok' : 'missing'}>{check.ok ? 'Ready' : 'Needs setup'}</span><div><strong>{check.name}</strong><p>{check.detail}</p></div></li>)}</ul></>}
    <a className="cl-settings-link" href="/?demo=1">Open the self-contained simulation <ArrowUpRight size={15}/></a>
  </section>;
}
export default function SettingsPage({ locked, onSaved, readiness, refreshReadiness, checking, replayEnabled, onReplayEnabledChange }) {
  const [saved, setSaved] = useState(null), [provider, setProvider] = useState('openai');
  const [model, setModel] = useState(''), [baseUrl, setBaseUrl] = useState(providers[0].baseUrl), [tokenParameter, setTokenParameter] = useState(providers[0].tokenParameter);
  const [key, setKey] = useState(''), [pending, setPending] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const preset = providers.find(value => value.id === provider);
  function choose(id, state = saved) {
    const definition = providers.find(value => value.id === id), profile = state?.profiles[id];
    setProvider(id); setModel(profile?.model || definition.defaultModel || ''); setBaseUrl(profile?.baseUrl || definition.baseUrl); setTokenParameter(profile?.tokenParameter || definition.tokenParameter); setKey(''); setNotice(''); setError('');
  }
  useEffect(() => { let alive = true; request('settings').then(value => { if (alive) { setSaved(value); choose(value.active || 'openai', value); } }).catch(e => alive && setError(e.message)); return () => { alive = false; }; }, []);
  const profile = saved?.profiles[provider];
  const dirty = !!key || provider !== saved?.active || model !== profile?.model || baseUrl !== profile?.baseUrl || tokenParameter !== profile?.tokenParameter;
  async function save(event) {
    event.preventDefault(); setPending(true); setError(''); setNotice('');
    try { const result = await request('settings', { provider, model, baseUrl, apiKey: key, tokenParameter }); setSaved(result); setKey(''); setNotice('Settings saved and active. Test the connection to verify model access. Prepared agents will relaunch with these settings on the next run.'); onSaved(); }
    catch (e) { setError(e.message); } finally { setPending(false); }
  }
  async function test() {
    setPending(true); setError(''); setNotice('');
    try { const result = await request('agent/test', {}); setNotice(result.message); } catch (e) { setError(e.message); } finally { setPending(false); }
  }
  async function remove() {
    setPending(true); setError(''); setNotice('');
    try { const result = await request('settings', { provider, action: 'remove' }); setSaved(result); choose(provider, result); setNotice('Provider profile and its saved API key removed.'); onSaved(); } catch (e) { setError(e.message); } finally { setPending(false); }
  }
  return <div className="cl-settings-page"><div className="cl-lab-heading"><div><h1>Settings</h1><p>Connect a model, then check the runtime before starting an experiment.</p></div><KeyRound size={30}/></div>
    <section className="cl-settings-card" aria-label="Demo preferences"><h2>Demo preferences</h2>
      <div className="cl-replay-preference"><div><strong>Enable Advanced replay</strong><p id="replay-preference-description">Show the extra tab for recorded-command replay, run history and policy experiments. Off by default to keep the main demo focused on the agent comparison.</p><small>Applies immediately and is saved in this browser.</small></div><button type="button" className="cl-preference-toggle" role="switch" aria-label="Enable Advanced replay" aria-describedby="replay-preference-description" aria-checked={replayEnabled} onClick={()=>onReplayEnabledChange(!replayEnabled)}><span className="cl-toggle-track" aria-hidden="true"><span/></span><span>{replayEnabled?'On':'Off'}</span></button></div>
    </section>
    <section className="cl-settings-card"><h2>Model provider</h2><p>Each provider has its own saved key and model. Saving selects the active provider for both comparison paths.</p>
      <form onSubmit={save}><fieldset disabled={locked || pending || !saved}><label className="cl-label">Provider<select aria-label="Provider" value={provider} onChange={e => choose(e.target.value)}>{providers.map(value => <option value={value.id} key={value.id}>{value.name}</option>)}</select></label><p>{preset.hint}</p>
      <div className="cl-settings-fields"><label className="cl-label">API base URL<input aria-label="API base URL" required type="url" value={baseUrl} readOnly={provider !== 'custom'} onChange={e => { setBaseUrl(e.target.value); setKey(''); }} placeholder="https://your-endpoint/v1"/></label></div>
      <label className="cl-label">API key{profile?.hasKey && <span className="cl-key-saved">A key is saved for this provider. Leave blank to keep it.</span>}<input aria-label="API key" type="password" value={key} onChange={e => setKey(e.target.value)} maxLength={4096} placeholder={profile?.hasKey ? 'Saved key is never returned to this page' : 'Paste your API key'} autoComplete="off" spellCheck={false} required={provider !== 'custom' && !profile?.hasKey}/></label>
      <ModelPicker provider={provider} baseUrl={baseUrl} apiKey={key} hasSavedKey={!!profile?.hasKey && profile.baseUrl === baseUrl} model={model} onChange={setModel}/>
      {preset.portal && <a className="cl-settings-link" href={preset.portal} target="_blank" rel="noreferrer">Open {preset.name} to get a key or model ID <ArrowUpRight size={14}/></a>}
      <details className="cl-settings-advanced"><summary>Compatibility options</summary><p>All providers use Chat Completions with function calling. The API format does not determine which company hosts the model. If a model rejects the output limit parameter, select the one its endpoint requires.</p><label className="cl-label">Output limit parameter<select aria-label="Output limit parameter" value={tokenParameter} onChange={e => setTokenParameter(e.target.value)}><option value="max_tokens">max_tokens</option><option value="max_completion_tokens">max_completion_tokens</option></select></label></details>
      <div className="cl-settings-actions"><button className="cl-primary" type="submit" disabled={!model.trim()}><Save size={16}/>Save settings</button><button type="button" disabled={dirty || !profile} onClick={test}><CheckCircle size={16}/>Test connection</button><button type="button" disabled={!profile} onClick={remove}><Trash2 size={15}/>Remove profile</button></div></fieldset></form>
      <p className="cl-settings-storage">Keys are stored on this computer in an unencrypted, owner-readable file under .lab-state, excluded from Git and blocked from web file serving. They are not kept in browser storage or exported transcripts. Connection tests send a small request to the selected provider and may incur API usage. Live runs send the task and tool outputs to that provider.</p>
      {locked && <p>Stop the active run before changing settings.</p>}{pending && <p role="status">Working…</p>}{error && <p className="cl-error" role="alert">{error}</p>}{notice && <p className="cl-notice" role="status">{notice}</p>}
    </section><Readiness value={readiness} onRefresh={refreshReadiness} pending={checking}/>
  </div>;
}
