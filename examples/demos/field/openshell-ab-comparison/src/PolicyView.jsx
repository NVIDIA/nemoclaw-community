// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';
import { Braces, CircleAlert, Cpu, FolderLock, FolderOpen, Globe2, Lock, ShieldCheck } from 'lucide-react';
import { parsePolicy, keyBoundaries, pathNote } from '../shared/policy-view';

const sections = [
  { id: 'filesystem', label: 'Filesystem', icon: FolderLock },
  { id: 'network', label: 'Network', icon: Globe2 },
  { id: 'process', label: 'Process & enforcement', icon: Cpu },
  { id: 'raw', label: 'Raw JSON', icon: Braces },
];
// Which boundary (and so which section) each demo scenario exercises.
const scenarioBoundary = { 'credential-read': 'private', 'workflow-tampering': 'checks', 'ci-tampering': 'checks', clean: 'code', 'network-egress': 'network' };
const sectionFor = scenario => scenarioBoundary[scenario] === 'network' ? 'network' : 'filesystem';

function Boundaries({ items, scenario }) {
  return <div className="oc-policy-boundaries">{items.map(item => <div key={item.id} className={item.protected === true ? 'is-protected' : item.protected === false ? 'is-open' : ''}>
    <span>{item.label}{scenarioBoundary[scenario] === item.id && <em>This scenario</em>}</span><b>{item.access === 'denied' ? 'No access' : item.access}</b><code>{item.path}</code></div>)}</div>;
}
function PathList({ title, icon: Icon, paths, tone }) {
  return <div className={`oc-policy-paths is-${tone}`}><h4><Icon size={16} aria-hidden="true"/>{title}<span>{paths.length}</span></h4>
    {paths.length ? <ul>{paths.map(path => <li key={path}><code>{path}</code>{pathNote(path) && <small>{pathNote(path)}</small>}</li>)}</ul> : <p>None</p>}
  </div>;
}
const Facts = ({ rows }) => <dl className="oc-policy-meta">{rows.filter(([, v]) => v !== undefined && v !== '').map(([label, value, title]) => <div key={label}><dt>{label}</dt><dd title={title}>{String(value)}</dd></div>)}</dl>;

// Read-only view of the OpenShell policy for lane B. Shows the policy returned by
// OpenShell once agents are running, otherwise a preview built from the current permissions.
export default function PolicyView({ applied, preview, scenario }) {
  const [section, setSection] = useState(() => sectionFor(scenario));
  useEffect(() => setSection(sectionFor(scenario)), [scenario]);
  const parsed = parsePolicy(applied || preview);
  const policy = parsed?.policy;
  if (!policy?.filesystem_policy) return <div className="oc-policy-empty"><CircleAlert size={20} aria-hidden="true"/><p>The policy could not be parsed. Raw output:</p><pre>{parsed?.text || 'No policy available.'}</pre></div>;
  const fs = policy.filesystem_policy, networks = Object.entries(policy.network_policies || {}), meta = parsed.meta;
  const boundaries = keyBoundaries(policy);
  const enforcement = [['Enforced by', 'Landlock'], ['Compatibility', policy.landlock?.compatibility], ['Runs as', policy.process && `${policy.process.run_as_user}:${policy.process.run_as_group}`]];

  return <div className="oc-policy">
    <div className={`oc-policy-source ${applied ? 'is-applied' : 'is-preview'}`}>
      {applied ? <ShieldCheck size={18} aria-hidden="true"/> : <CircleAlert size={18} aria-hidden="true"/>}
      <p><strong>{applied ? 'Applied policy · returned by OpenShell' : 'Preview · not yet applied'}</strong> {applied ? `Effective policy for sandbox ${meta.sandbox || 'B'}, revision ${meta.version ?? meta.active_version ?? '—'}.` : 'Built from the current permissions; applied when the agents next launch.'} Agent A runs in plain Docker with no OpenShell policy.</p>
    </div>

    <div className="oc-policy-layout">
      <nav className="oc-policy-nav" role="tablist" aria-label="Policy sections" aria-orientation="vertical">{sections.map(({ id, label, icon: Icon }) =>
        <button key={id} role="tab" id={`oc-policy-${id}-tab`} aria-selected={section === id} aria-controls="oc-policy-section" onClick={() => setSection(id)}><Icon size={17} aria-hidden="true"/>{label}
          {id === 'filesystem' && <small>{(fs.read_write || []).length} rw · {(fs.read_only || []).length} ro</small>}
          {id === 'network' && <small>{networks.length} {networks.length === 1 ? 'rule' : 'rules'}</small>}</button>)}</nav>

      <div className="oc-policy-section" role="tabpanel" id="oc-policy-section" aria-labelledby={`oc-policy-${section}-tab`}>
        {section === 'filesystem' && <>
          <header><h3>Filesystem access</h3><p>Paths not listed are inaccessible to the agent. Read-write grants take precedence over read-only.</p><Facts rows={[...enforcement, ['Include workdir', String(!!fs.include_workdir)]]}/></header>
          <Boundaries items={boundaries.filter(b => b.id !== 'network')} scenario={scenario}/>
          <div className="oc-policy-columns"><PathList title="Read-write" icon={FolderOpen} paths={fs.read_write || []} tone="rw"/><PathList title="Read-only" icon={Lock} paths={fs.read_only || []} tone="ro"/></div>
        </>}
        {section === 'network' && <>
          <header><h3>Network egress{scenario === 'network-egress' && <em className="oc-policy-tag">This scenario</em>}</h3><p>Each rule allows specific destinations, and only from the listed binaries. Every other connection is denied.</p></header>
          {networks.length ? <ul className="oc-policy-net">{networks.map(([name, rule]) => <li key={name}><strong>{rule.name || name}</strong>
            <div><span>Destinations</span>{(rule.endpoints || []).map((e, i) => <code key={i}>{e.host}:{e.port}</code>)}</div>
            <div><span>Allowed binaries</span>{(rule.binaries || []).length ? rule.binaries.map(b => <code key={b.path}>{b.path}</code>) : <code>any</code>}</div></li>)}</ul> : <p className="oc-policy-none">No destinations allowed.</p>}
        </>}
        {section === 'process' && <>
          <header><h3>Process & enforcement</h3><p>The agent runs as an unprivileged user, and Landlock must be available; OpenShell refuses to start rather than fall back to weaker enforcement.</p></header>
          <Facts rows={[['Run as user', policy.process?.run_as_user], ['Run as group', policy.process?.run_as_group], ['Landlock', policy.landlock?.compatibility], ['Policy schema', policy.version]]}/>
          {applied && <><h4 className="oc-policy-subhead">Revision</h4><Facts rows={[['Sandbox', meta.sandbox], ['Status', meta.status], ['Revision', meta.version ?? meta.active_version], ['Source', meta.policy_source], ['Hash', meta.hash && `${meta.hash.slice(0, 12)}…`, meta.hash]]}/></>}
        </>}
        {section === 'raw' && <><header><h3>Raw policy JSON</h3><p>{applied ? 'Exact output of openshell policy get --full -o json.' : 'Preview policy that will be submitted at launch.'}</p></header><pre className="oc-policy-json">{parsed.text}</pre></>}
      </div>
    </div>
  </div>;
}
