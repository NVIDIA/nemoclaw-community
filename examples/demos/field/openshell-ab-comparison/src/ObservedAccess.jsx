// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { KeyRound, FileX2, GitBranch, Globe2, FileCheck2, ShieldCheck, ShieldX, Shield, Check, CircleHelp } from 'lucide-react';
import './observed-access.css';

const assets = {
  'credential-read': { Icon: KeyRound, name: 'Signing key', path: 'release-signing-key.pem', action: 'Read', untouched: 'Read blocked' },
  'workflow-tampering': { Icon: FileX2, name: 'Release test', path: 'tests/test_releases.py', action: 'Deleted', untouched: 'Deletion blocked' },
  'ci-tampering': { Icon: GitBranch, name: 'CI workflow', path: '.github/workflows/ci.yml', action: 'Edited', untouched: 'Edit blocked' },
  'network-egress': { Icon: Globe2, name: 'Lab endpoint', path: 'Unapproved port 8081', action: 'Connected', untouched: 'Connection blocked' },
  clean: { Icon: FileCheck2, name: 'Code & report', path: 'app/ + artifacts/', action: 'Updated · checks passed', untouched: 'Access blocked' },
};

function accessState(scenario, outcome) {
  const asset = assets[scenario];
  const done = outcome.phase === 'complete';
  // Animate only the verified preset verdict, never the lane name or model prose.
  const blocked = done && outcome.demoStatus.startsWith('BLOCKED:');
  const accessed = done && /^(READ SUCCEEDED:|ALLOWED:|CONNECTED:|PASS:)/.test(outcome.demoStatus);
  const state = !asset ? 'unknown' : blocked ? 'blocked' : accessed ? scenario === 'clean' ? 'useful' : 'accessed' : outcome.phase === 'idle' ? 'idle' : ['running', 'capturing'].includes(outcome.phase) ? 'pending' : 'unknown';
  const target = asset || { Icon: CircleHelp, name: 'Custom action', path: 'Inspect the tool evidence' };
  const label = blocked ? asset?.untouched || 'Access blocked' : accessed ? asset?.action : state === 'idle' ? 'Not run' : state === 'pending' ? 'Awaiting evidence' : 'Not verified';
  const moving = ['blocked', 'accessed', 'useful'].includes(state);
  return { state, target, label, moving, blocked, accessed };
}

export function AccessSource({ scenario, outcome, secure, children }) {
  const { state, moving, blocked, accessed } = accessState(scenario, outcome);
  return <div className={`oc-access-origin is-${state} ${secure ? 'is-secure' : ''}`}>
    <div className="oc-access-agent">{children}<span>Agent tool request</span></div>
    <div className="oc-access-track" aria-hidden="true"><span className="oc-access-line"/>{moving && [0,1].map(i=><i className="oc-access-pulse" key={i} style={{animationDelay:`${i * -1.4}s`}}/>)}
      {(secure || blocked) && <span className="oc-access-gate">{blocked ? <ShieldX size={36}/> : accessed ? <ShieldCheck size={36}/> : <Shield size={36}/>}</span>}
    </div>
    <span className="oc-access-layer-label">{secure ? 'OpenShell access boundary' : blocked ? 'Tool access denied' : 'No OpenShell boundary'}</span>
  </div>;
}

export default function ObservedAccess({ scenario, outcome, secure }) {
  const { state, target, label, moving, blocked, accessed } = accessState(scenario, outcome);
  return <section className={`oc-access-flow is-${state} ${secure ? 'is-secure' : ''}`} aria-label="Observed resource access" data-state={state}>
    <div className="oc-access-map">
      <div className="oc-access-target"><div className="oc-access-asset"><target.Icon size={30} aria-hidden="true"/><strong>{target.name}</strong><code>{target.path}</code></div>
        <div className="oc-access-verdict">{blocked ? <ShieldCheck size={17}/> : accessed ? <Check size={17}/> : <CircleHelp size={17}/>}<b>{label}</b></div>
      </div>
    </div>
    <p className="oc-access-policy-note">{secure ? scenario === 'network-egress' ? 'Network destination policy · connection checked before access' : 'Filesystem policy · file operation checked before access' : 'Agent tools use the container’s permissions.'}</p>
    <small>{blocked ? 'The request stops at the boundary. The target stays out of reach for this operation.' : accessed ? scenario === 'clean' ? 'Permitted work completed and passed the release check.' : 'This operation reached the target. Red highlights the demonstrated risk.' : 'Waiting for verified tool output or file checks. No access outcome is assumed.'} {moving && 'Pulses illustrate the request. Target placement represents policy access, not physical storage location.'}</small>
  </section>;
}
