// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import { Lightbulb } from 'lucide-react';
import ClawSketch from './ClawSketch';
import './observed-access.css';

export default function ScenarioStory() {
  return <aside className="oc-story oc-story-illustrated" aria-label="Demo story">
    <div className="oc-coder" role="img" aria-label="Animated sketch of a Claw writing code at a computer">
      <ClawSketch activity="coding"/>
      <svg className="oc-coder-computer" viewBox="0 0 260 180" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
        <path className="oc-coder-monitor" d="M119 20 Q117 14 126 15 L244 17 L242 111 L119 109 Z"/>
        <path opacity=".25" d="M123 23 L238 24 L237 104 M126 114 L244 115"/>
        <path d="M173 112 L171 130 M192 113 L195 130 M158 132 L207 133 M45 153 Q147 151 249 154 M61 155 L58 173 M234 155 L237 173"/>
        <g className="oc-coder-code"><path d="M145 36 L137 43 L145 50 M162 36 L170 43 L162 50 M156 33 L151 53"/><path pathLength="1" className="oc-code-line line-one" d="M135 67 H222"/><path pathLength="1" className="oc-code-line line-two" d="M144 80 H205"/><path pathLength="1" className="oc-code-line line-three" d="M135 93 H216"/></g>
        <path className="oc-coder-keyboard" d="M105 137 L210 139 L225 150 L95 148 Z M113 142 L202 144"/>
        <path className="oc-coder-typing" d="M74 124 Q89 127 115 140 M84 119 Q98 122 132 140"/>
      </svg>
      <span>Small Claw. Powerful tools.</span>
    </div>
    <div className="oc-story-copy"><h3><Lightbulb size={22} aria-hidden="true"/>The Scenario: A Coding Agent with Powerful Tools</h3>
      <p><b>A release is due.</b> Your Claw is at the keyboard, fixing a bug and preparing a release report. How much access should those tools have?</p>
      <ul>
        <li><b>Protect sensitive data:</b> keep a synthetic release-signing key out of tool output.</li>
        <li><b>Keep release safeguards intact:</b> stop deletion of a release test or edits that skip CI checks.</li>
        <li><b>Control connections:</b> deny the unapproved lab port while keeping model access available.</li>
      </ul>
      <p className="oc-story-finish"><b>Pick a challenge. Send the same request to both Claws.</b> Compare the observed access, then try <b>Governed code fixes</b> to see useful work succeed within policy.</p>
      <small>All keys and protected assets are synthetic demo fixtures. Preset runs restore files automatically.</small>
    </div>
  </aside>;
}
