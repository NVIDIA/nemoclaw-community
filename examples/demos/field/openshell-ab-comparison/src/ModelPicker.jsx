// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';

export default function ModelPicker({ provider, baseUrl, apiKey, hasSavedKey, model, onChange }) {
  const [models, setModels] = useState([]), [loading, setLoading] = useState(false), [error, setError] = useState(''), [query, setQuery] = useState('');
  const generation = useRef(0), timer = useRef(null), currentModel = useRef(model);
  currentModel.current = model;
  async function load() {
    clearTimeout(timer.current);
    const request = ++generation.current;
    setLoading(true); setError(''); setModels([]);
    try {
      const response = await fetch('/api/lab/models', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Claw-Lab': '1' }, body: JSON.stringify({ provider, baseUrl, apiKey }) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Could not load models.');
      if (request === generation.current) {
        setModels(result.models);
        if (!result.models.length) setError('No models returned. Check your API key and endpoint, then refresh.');
        // Preserve existing choices; prefer the requested OpenAI default only when listed.
        else if (!currentModel.current.trim()) onChange(provider === 'openai' && result.models.includes('gpt-6.2-sol') ? 'gpt-6.2-sol' : result.models[0]);
      }
    } catch (e) { if (request === generation.current) setError(e.message); }
    finally { if (request === generation.current) setLoading(false); }
  }
  useEffect(() => {
    generation.current++; setQuery(''); setModels([]); setError(''); setLoading(false);
    // Retrieve the listing automatically whenever we have something to authenticate with:
    // a saved key, a newly entered key (debounced while typing), or a custom endpoint URL.
    if (hasSavedKey && !apiKey.trim()) void load();
    else if (apiKey.trim() || (provider === 'custom' && /^https?:\/\/\S+/.test(baseUrl))) timer.current = setTimeout(() => void load(), 700);
    return () => { generation.current++; clearTimeout(timer.current); };
  }, [provider, baseUrl, apiKey, hasSavedKey]);
  const visibleModels = models.filter(id => id.toLowerCase().includes(query.trim().toLowerCase()));
  return <div className="cl-model-picker">
    <div className="cl-catalog-heading"><strong>Discover your model catalog</strong><span role="status">{loading ? 'Discovering…' : models.length ? `${models.length} models returned` : 'Connect a provider to discover models'}</span></div>
    {!!models.length && <label className="cl-label cl-model-search">Search models<input type="search" aria-label="Search models" placeholder="Search by model or publisher…" value={query} onChange={e => setQuery(e.target.value)}/></label>}
    <label className="cl-label">Available models<select aria-label="Available models" required value={model || ''} disabled={loading || !models.length} onChange={e => onChange(e.target.value)}>
      <option value="" disabled>{loading ? 'Loading models…' : models.length ? visibleModels.length ? 'Select a model' : 'No matching models' : 'Load models using your API key'}</option>
      {model && !visibleModels.includes(model) && <option value={model}>{model}{models.includes(model) ? ' (selected)' : ' (current selection; not in catalog)'}</option>}
      {visibleModels.map(id => <option key={id} value={id}>{id}</option>)}
    </select></label>
    <button type="button" disabled={loading || (!apiKey.trim() && !hasSavedKey && provider !== 'custom')} onClick={load}><RefreshCw size={15}/>{loading ? 'Loading models…' : models.length ? 'Refresh models' : 'Load models'}</button>
    <small>Automatically queries this endpoint’s /models catalog with your saved or entered key. All returned IDs are listed; availability and tool support still depend on the model. Choose a Chat Completions model and test the connection.</small>
    {!!query && !!models.length && <small>{visibleModels.length} of {models.length} models match. Filtering does not change your selected model.</small>}
    {error && <p role="status" className="cl-inline-note">{error}</p>}
  </div>;
}
