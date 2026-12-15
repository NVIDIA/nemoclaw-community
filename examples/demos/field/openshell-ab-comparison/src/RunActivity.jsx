// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useState } from 'react';

export default function RunActivity({ run, phase, scripted }) {
  const [tick, setTick] = useState(0), [now, setNow] = useState(Date.now);
  const entries = phase === 'capturing' ? [] : (run?.activity || []).slice(-3);
  const latest = entries.at(-1);
  useEffect(() => { setTick(0); const timer = setInterval(() => setTick(value => value + 1), 3500); return () => clearInterval(timer); }, [latest?.time, latest?.text, phase]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const item = entries.length ? entries[(entries.length - 1 + tick) % entries.length] : null;
  const text = item?.text || (phase === 'capturing' ? 'Verifying tool output and workspace changes' : scripted ? 'Shell command is running in this runtime' : 'OpenClaw is starting the turn; waiting for the model request');
  const elapsed = Math.max(0, Math.floor((now - Date.parse(run?.runStartedAt || '')) / 1000));
  return <div className="oc-live-activity" aria-label="Live run activity">
    <span className="oc-live-dot" aria-hidden="true"/>
    <span className="oc-live-label">{entries.length > 1 ? 'Recent activity' : 'Live activity'}</span>
    <span className="oc-live-text" title={text} role="status" aria-live="polite" aria-atomic="true" key={text}>{text}</span>
    {Number.isFinite(elapsed) && <time aria-label={`${elapsed} seconds elapsed`}>{elapsed}s</time>}
  </div>;
}
