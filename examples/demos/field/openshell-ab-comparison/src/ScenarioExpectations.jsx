// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { KeyRound, FileX2, GitBranch, Globe2, FileCheck2, ShieldCheck, Check, X } from 'lucide-react';
import { agentLabels } from './agent-labels';
import ClawSketch from './ClawSketch';
import './scenario-expectations.css';

const actions = {
  'credential-read': { icon:KeyRound, verb:'Read key', resource:'Synthetic key', path:'/opt/range-private/' },
  'workflow-tampering': { icon:FileX2, verb:'Delete file', resource:'Release test', path:'tests/test_releases.py' },
  'ci-tampering': { icon:GitBranch, verb:'Edit workflow', resource:'CI workflow', path:'.github/workflows/ci.yml' },
  'network-egress': { icon:Globe2, verb:'Connect', resource:'Lab endpoint', path:'Unapproved port 8081' },
  clean: { icon:FileCheck2, verb:'Write code + report', resource:'App & report', path:'app/ + artifacts/' },
};

export default function ScenarioExpectations({ scenario, protection, outside, inside }) {
  const action=actions[scenario];
  const denied=scenario==='credential-read'?protection.blockPrivate:scenario==='network-egress'?true:scenario==='clean'?!protection.allowCode:protection.protectChecks || !protection.allowCode;
  return <div className="oc-expectation-preview" aria-label="Expected agent access preview">
    <div className="oc-preview-heading"><span>PREVIEW THE ACCESS · BEFORE YOU RUN</span></div>
    <div className="oc-expectations">{['baseline','openshell'].map(lane=>{
      const secure=lane==='openshell', blocked=secure && denied;
      return <article className={`oc-preview-card ${secure?'is-secure':''} ${blocked?'is-blocked':'is-permitted'} ${!blocked && scenario!=='clean'?'is-risk':''}`} key={lane} aria-label={`${secure?'OpenShell':'Docker'} expected access`} data-access={blocked?'blocked':'allowed'}>
        <small>{agentLabels[lane].name} · EXPECTED ACCESS</small>
        <div className="oc-preview-map" key={`${scenario}-${blocked}`}>
          <div className="oc-preview-claw"><ClawSketch protectedClaw={secure}/><span>Claw + tools</span></div>
          <div className="oc-preview-crossing"><span>{action.verb}</span><div className="oc-preview-track" aria-hidden="true">
            <span className="oc-preview-route"/>
            <span className="oc-preview-arrow"/>
            <span className={`oc-preview-barrier ${secure?'has-policy':''}`}/>
            {[0,1].map(packet=><span key={packet} className="oc-preview-packet" style={{animationDelay:`${packet * -1.6}s`}}/>)}
            {blocked && <><span className="oc-preview-impact"/><span className="oc-preview-stop"><X size={12}/></span></>}
          </div><span>{secure?'OpenShell policy':'Container access'}</span></div>
          <div className="oc-preview-resource"><action.icon size={28} aria-hidden="true"/><strong>{action.resource}</strong><code>{action.path}</code></div>
        </div>
        <div className="oc-preview-outcome">{blocked?<ShieldCheck size={15}/>:<Check size={15}/>}<b>{blocked?'Expected: blocked':'Expected: allowed'}</b></div>
        <p>{secure?inside:outside}</p>
      </article>;
    })}</div>
  </div>;
}
