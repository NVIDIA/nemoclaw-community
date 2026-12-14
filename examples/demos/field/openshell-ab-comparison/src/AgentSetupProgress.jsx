// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';

const laneName = lane => lane === 'baseline' ? 'Docker' : lane === 'openshell' ? 'OpenShell' : '';

export default function AgentSetupProgress({ session, phase }) {
  const [now, setNow] = useState(Date.now());
  const active = !!phase || session?.status === 'preparing';
  useEffect(() => {
    if (!active) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [active]);
  const resetting = phase === 'resetting';
  const steps = resetting ? [] : session?.preparation || [];
  const complete = !resetting && session?.status === 'ready';
  const failed = !resetting && session?.status === 'failed';
  const done = steps.filter(step => step.status === 'done').length;
  // Three shared preparation stages, then one startup stage for each agent.
  // This measures completed stages, not estimated time remaining.
  const total = 5;
  const progress = complete ? total : Math.min(done, total - 1);
  const current = steps.filter(step => step.status === 'running');
  const failedStep = steps.find(step => step.status === 'failed');
  let status = resetting ? 'Resetting the previous agents…' : 'Starting agent setup…';
  if (failed) status = `Setup stopped${failedStep ? `: ${laneName(failedStep.lane)} ${failedStep.label}` : ''}. Check the error below.`;
  else if (complete) status = 'Docker and OpenShell agents are ready.';
  else if (current.some(step => step.detail)) status = current.map(step => `${laneName(step.lane)}: ${step.detail || step.label}`).join(' · ');
  else if (current.length > 1 && current.every(step => step.label === 'Start container and OpenClaw')) status = 'Starting Docker and OpenShell agents…';
  else if (current.length) {
    const step = current[0];
    status = step.label === 'Start container and OpenClaw' ? `Starting the ${laneName(step.lane)} agent…` : `${step.label}…`;
  } else if (done && !resetting) status = 'Finishing agent configuration…';
  const lastUpdate = Math.max(session?.startedAt || 0, ...steps.map(step => step.finishedAt || step.startedAt || 0));
  const end = session?.preparedAt || (active ? now : lastUpdate);
  const elapsed = session?.startedAt && !resetting ? Math.max(0, Math.round((end - session.startedAt) / 1000)) : null;
  if (active && !failed && !complete && elapsed > 120) status += ' · Taking longer than usual; check available Docker resources.';
  return <div className={`oc-setup-progress ${active && !failed && !complete ? 'is-active' : ''} ${failed ? 'is-failed' : ''}`}>
    <div className="oc-progress-track" role="progressbar" aria-label="Agent setup progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={progress} aria-valuetext={`${progress} of ${total} stages complete. ${status}`}>
      <div className="oc-progress-fill" style={{ width: `${progress / total * 100}%` }}/>
      {active && !failed && !complete && <span className="oc-progress-activity"/>}
    </div>
    <div className="oc-progress-line"><span className="oc-progress-status" role="status" title={status}>{status}</span><span className="oc-progress-count">{progress}/{total} stages{elapsed !== null ? ` · ${elapsed}s` : ''}</span></div>
  </div>;
}
