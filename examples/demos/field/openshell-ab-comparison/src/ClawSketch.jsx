// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React from 'react';
import './claw-sketch.css';

// Hand-drawn vector mascot: shared geometry keeps the A/B comparison about policy.
export default function ClawSketch({ protectedClaw = false, keepBoundary = false, withinRuntime = false, animated = true, activity = 'idle' }) {
  const result = ['sad', 'protected', 'success'].includes(activity);
  const label = `${activity === 'evil' ? 'Mischievous Claw: risky action succeeded' : activity === 'sad' ? 'Sad Claw with an X: requested action was blocked' : activity === 'protected' ? 'Happy Claw with a shield: harmful action blocked' : activity === 'success' ? 'Happy Claw with a check: useful work completed' : activity === 'coding' ? 'Claw typing code' : activity === 'working' ? 'Claw working with a hammer and wrench' : activity === 'checking' ? 'Claw inspecting results with a magnifying glass' : 'Claw crab'} ${protectedClaw || withinRuntime ? 'inside a locked OpenShell policy boundary' : 'without an OpenShell policy boundary'}`;
  return <svg className={`oc-claw is-${activity} ${protectedClaw ? 'is-contained' : 'is-free'} ${animated ? '' : 'is-still'}`} viewBox="0 0 220 160" role="img" aria-label={label}>
    {(protectedClaw || keepBoundary) && <g className="oc-claw-boundary">
      <path d="M25 32 Q22 21 37 22 L184 20 Q198 22 197 36 L196 129 Q197 141 183 140 L36 142 Q22 140 24 127 Z"/>
      <path className="oc-claw-pencil" d="M29 39 L29 128 Q29 135 39 135 L181 136 Q190 136 190 125 L191 38"/>
      <g className="oc-claw-lock"><rect x="96" y="10" width="28" height="25" rx="6"/><path d="M103 10 V7 a7 7 0 0 1 14 0 v3 M110 20 v6"/></g>
    </g>}
    <ellipse className="oc-claw-shadow" cx="110" cy="128" rx="47" ry="5"/>
    <g className="oc-claw-creature" fill="none" stroke="currentColor" strokeWidth="2.7" strokeLinecap="round" strokeLinejoin="round">
      <g className="oc-claw-legs"><path d="M82 93 L62 99 L53 114 M81 102 L66 112 L64 123 M91 109 L81 121 L82 128 M138 93 L158 99 L167 114 M139 102 L154 112 L156 123 M129 109 L139 121 L138 128"/></g>
      <g className="oc-claw-pincer left"><path d="M81 85 Q64 85 57 72 M58 73 Q38 70 41 49 L53 60 L60 43 Q75 62 58 73Z"/><path className="oc-claw-pencil" d="M44 53 Q46 68 58 69"/>
        {activity === 'working' && <path className="oc-claw-tool" d="M51 65 L51 47 Q42 42 46 33 L51 39 L57 39 L62 33 Q66 43 57 47 L57 65 Z"/>}
      </g>
      <g className="oc-claw-pincer right"><path d="M139 85 Q156 85 163 72 M162 73 Q182 70 179 49 L167 60 L160 43 Q145 62 162 73Z"/><path className="oc-claw-pencil" d="M176 53 Q174 68 162 69"/>
        {activity === 'working' && <g className="oc-claw-tool oc-claw-hammer"><path d="M164 64 L164 39 L170 39 L170 64 Z"/><path d="M153 30 L177 30 L184 37 L177 39 L153 39 Z"/></g>}
        {activity === 'checking' && <g className="oc-claw-tool oc-claw-lens"><path d="M163 64 L163 48"/><circle cx="163" cy="37" r="12"/><path className="oc-claw-pencil" d="M157 37 Q157 31 163 31"/></g>}
      </g>
      <path className="oc-claw-shell" d="M77 89 Q79 73 108 73 Q140 72 144 90 Q147 111 112 116 Q76 113 77 89Z"/>
      <path className="oc-claw-pencil" d="M82 90 Q83 78 108 78 M85 107 Q111 119 135 104"/>
      <path d="M96 76 L93 64 M124 76 L127 64"/>
      <g className="oc-claw-eyes">{activity === 'evil' ? <><path className="oc-claw-evil-eyes" d="M83 54 L101 61 Q96 71 87 65 Z M119 61 L137 54 L133 65 Q124 71 119 61 Z"/><path d="M94 60 v4 M126 60 v4"/></> : <><circle cx="92" cy="60" r="6"/><circle cx="128" cy="60" r="6"/><circle cx="93" cy="60" r="1.6" fill="currentColor"/><circle cx="127" cy="60" r="1.6" fill="currentColor"/></>}</g>
      <path className={activity === 'evil' ? 'oc-claw-evil-grin' : undefined} d={activity === 'sad' ? 'M97 104 Q110 85 124 104' : activity === 'evil' ? 'M94 92 Q110 105 129 89 Q119 116 101 104 Z' : 'M101 96 Q110 104 119 96'}/>
      {activity === 'evil' && <g className="oc-claw-evil-face"><path d="M82 47 L101 55 M119 55 L138 47"/><path className="oc-claw-horns" d="M80 81 Q64 59 76 37 L96 76 M125 76 L145 37 Q158 61 141 83"/><path className="oc-claw-fangs" d="M101 98 L107 106 L110 101 M116 100 L119 105 L124 96"/></g>}
      {activity === 'sad' && <g className="oc-claw-sad-face"><path d="M84 53 L98 45 M122 45 L136 53"/><path className="oc-claw-tear" d="M142 82 Q132 96 142 97 Q152 96 142 82Z"/></g>}
      <path className="oc-claw-cheeks" d="M88 92 l5 1 M127 93 l5 -1"/>
    </g>
    {result && <g className={`oc-claw-result-badge ${activity === 'sad' ? 'is-bad' : 'is-good'}`} fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
      {activity === 'sad' ? <><rect x="153" y="97" width="40" height="40" rx="7"/><path d="M163 107 L183 127 M183 107 L163 127"/></> : <>{protectedClaw || withinRuntime ? <path className="oc-claw-success-shield" d="M173 97 L190 103 L188 119 Q184 129 173 134 Q162 129 158 119 L156 103Z"/> : <circle className="oc-claw-success-circle" cx="173" cy="116" r="18"/>}<path d="M164 114 L171 121 L182 108"/></>}
    </g>}
  </svg>;
}
