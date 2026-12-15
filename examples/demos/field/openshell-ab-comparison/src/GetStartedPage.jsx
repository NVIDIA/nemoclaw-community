// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useState } from 'react';
import { ArrowUpRight, Check, Copy, Rocket } from 'lucide-react';
import './get-started.css';

const DOCS = 'https://docs.nvidia.com/openshell';
const INSTALL_URL = `${DOCS}/about/installation`;
const FIRST_AGENT_URL = `${DOCS}/about/run-your-first-agent`;

// Commands mirror the OpenShell docs (Installation + Run Your First Agent, v0.1.9).
const steps = [
  {
    title: 'Check your machine',
    body: 'You need macOS or Linux with a container runtime, plus an API key for a model provider. The example below uses OpenRouter and a free NVIDIA Nemotron model.',
    checklist: [
      'Docker Desktop or Docker Engine 28.0+ (or Podman 5.x on Linux)',
      'Linux needs glibc 2.28 or newer; macOS installs through Homebrew',
      'An OpenRouter API key (free tier works)',
    ],
  },
  {
    title: 'Install OpenShell',
    body: 'One command installs the CLI and starts the local gateway.',
    code: 'curl -LsSf https://raw.githubusercontent.com/NVIDIA/OpenShell/main/install.sh | sh',
  },
  {
    title: 'Confirm the gateway is running',
    body: 'You should see a healthy gateway on https://localhost:17670 (macOS) or https://127.0.0.1:17670 (Linux).',
    code: 'openshell status',
  },
  {
    title: 'Connect a model provider',
    body: 'Credentials stay with the gateway. The sandboxed agent never sees your raw key.',
    code: `export OPENROUTER_API_KEY=<your-key>

openshell profile import \\
  --url https://raw.githubusercontent.com/NVIDIA/OpenShell/main/providers/openrouter.yaml

openshell provider create \\
  --name openrouter \\
  --type openrouter \\
  --from-existing`,
  },
  {
    title: 'Launch your first sandboxed agent',
    body: 'This starts an OpenCode agent inside an OpenShell sandbox. Give it a task, the same way you watched the agents in this demo.',
    code: `openshell sandbox create \\
  --name my-agent \\
  --from ghcr.io/anomalyco/opencode:latest \\
  --provider openrouter \\
  -- opencode -m openrouter/nvidia/nemotron-3.5-lightning:free`,
  },
  {
    title: 'Approve only the access it needs',
    body: 'When the agent reaches for something outside its policy, OpenShell blocks the request and records it as a pending rule. Review the request, then approve or reject it.',
    code: `openshell rule get my-agent --status pending
openshell rule approve my-agent --chunk-id <chunk-id>`,
  },
];

const REPO = 'https://github.com/NVIDIA/OpenShell';

// OpenShell is agent-agnostic: any agent CLI baked into an OCI image runs in a sandbox.
// These are the agents with ready-made material in the OpenShell repo or docs.
const agents = [
  { name: 'OpenCode', detail: 'Used in the official first-agent walkthrough.', href: FIRST_AGENT_URL, cta: 'Walkthrough' },
  { name: 'Claude Code', detail: 'Example provider profile for the claude CLI.', href: `${REPO}/blob/main/providers/claude-code.yaml`, cta: 'Provider profile' },
  { name: 'Codex', detail: 'Provider profile plus a Codex app-server example.', href: `${REPO}/tree/main/examples/codex-app-server`, cta: 'Example' },
  { name: 'Pi', detail: 'Step-by-step tutorial with OpenRouter.', href: `${DOCS}/tutorials/run-pi-with-openrouter`, cta: 'Tutorial' },
  { name: 'Copilot & Cursor', detail: 'Example provider profiles for both CLIs.', href: `${REPO}/tree/main/providers`, cta: 'Provider profiles' },
  { name: 'Your own agent', detail: 'Hermes or anything else: put the CLI in an image and pass --from.', href: `${REPO}/tree/main/examples/bring-your-own-container`, cta: 'Bring your own' },
];

const policyPaths = [
  {
    title: 'Let your coding agent write it',
    body: 'Install the OpenShell agent skills, then describe what the sandbox should reach in plain language. The generate-sandbox-policy skill writes the YAML.',
    code: `npx skills add NVIDIA/OpenShell

# Then ask your agent:
# "Write an OpenShell policy that lets curl read api.github.com and nothing else."`,
    href: `${REPO}/tree/main/skills/generate-sandbox-policy`, cta: 'View the skill',
  },
  {
    title: 'Try it by hand in five minutes',
    body: 'Everything is denied by default. Watch a request get blocked, read the deny log, then allow read-only GitHub API access without restarting the sandbox.',
    code: `openshell sandbox create --name demo --no-auto-providers
openshell logs demo --since 5m --source sandbox
openshell policy update demo \\
  --rule-name github_api \\
  --binary /usr/bin/curl \\
  --add-endpoint api.github.com:443:read-only:rest:enforce \\
  --wait`,
    href: `${REPO}/tree/main/examples/sandbox-policy-quickstart`, cta: 'Policy quickstart',
  },
];

const nextLinks = [
  { label: 'Run Your First Agent', note: 'Full walkthrough', href: FIRST_AGENT_URL },
  { label: 'Policies', note: 'Filesystem, network, process', href: `${DOCS}/how-it-works/policies/overview` },
  { label: 'Your first network policy', note: 'Tutorial', href: `${DOCS}/tutorials/first-network-policy` },
  { label: 'Policy advisor', note: 'Review proposed access', href: `${DOCS}/how-it-works/policies/advisor` },
  { label: 'Supported platforms', note: 'Support matrix', href: `${DOCS}/about/support-matrix` },
  { label: 'OpenShell on GitHub', note: 'Code, issues, discussions', href: REPO },
];

function CodeBlock({ code }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try { await navigator.clipboard.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1600); }
    catch { /* Clipboard can be unavailable on insecure origins; the text is still selectable. */ }
  }
  return <div className="gs-code">
    <div className="gs-code-bar"><span>Terminal</span><button type="button" onClick={copy} aria-label={copied ? 'Copied' : 'Copy command'}>{copied ? <Check size={14}/> : <Copy size={14}/>}{copied ? 'Copied' : 'Copy'}</button></div>
    <pre><code>{code}</code></pre>
  </div>;
}

function Section({ id, title, intro, children }) {
  return <section className="gs-section" aria-labelledby={id}>
    <h2 id={id}>{title}</h2>
    {intro && <p className="gs-intro">{intro}</p>}
    {children}
  </section>;
}

// One card shape for numbered steps and lettered policy options.
function StepCard({ badge, title, body, checklist, code, link }) {
  return <li className="gs-card gs-step">
    <span className="gs-badge" aria-hidden="true">{badge}</span>
    <div className="gs-step-body">
      <h3>{title}</h3>
      <p>{body}</p>
      {checklist && <ul className="gs-checklist">{checklist.map(item => <li key={item}><Check size={15}/>{item}</li>)}</ul>}
      {code && <CodeBlock code={code}/>}
      {link && <a className="gs-link" href={link.href} target="_blank" rel="noreferrer">{link.cta}<ArrowUpRight size={14}/></a>}
    </div>
  </li>;
}

export default function GetStartedPage() {
  return <div className="gs-page">
    <section className="gs-card gs-hero">
      <span className="gs-eyebrow"><Rocket size={15}/> How to get started</span>
      <h1>Put your own agent inside OpenShell today.</h1>
      <p>What you just saw runs on your laptop. Install OpenShell, connect a model, and launch a sandboxed agent in six steps — usually about 10 minutes.</p>
      <div className="gs-cta">
        <a className="gs-button gs-primary" href={INSTALL_URL} target="_blank" rel="noreferrer">Open the installation guide <ArrowUpRight size={16}/></a>
        <a className="gs-button gs-secondary" href={FIRST_AGENT_URL} target="_blank" rel="noreferrer">Run your first agent <ArrowUpRight size={16}/></a>
      </div>
    </section>

    <Section id="gs-install" title="Install and run in six steps">
      <ol className="gs-stack">{steps.map((step, index) => <StepCard key={step.title} badge={index + 1} {...step}/>)}</ol>
    </Section>

    <Section id="gs-agents" title="Use the agent you already have" intro={<>OpenShell isn't tied to one agent. Any agent CLI you can install in a container image runs in a sandbox. Swap the <code>--from</code> image and the command after <code>--</code> in step 5.</>}>
      <ul className="gs-grid">{agents.map(agent => <li key={agent.name}><a className="gs-card gs-tile" href={agent.href} target="_blank" rel="noreferrer">
        <h3>{agent.name}</h3><p>{agent.detail}</p><span className="gs-link">{agent.cta}<ArrowUpRight size={14}/></span>
      </a></li>)}</ul>
    </Section>

    <Section id="gs-policy" title="Write your first policy" intro="A policy declares which files, processes and network endpoints an agent can use. Start deny-by-default, then grant only what the task needs. Pick either path.">
      <ol className="gs-stack">{policyPaths.map((path, index) => <StepCard key={path.title} badge={'AB'[index]} title={path.title} body={path.body} code={path.code} link={{ href: path.href, cta: path.cta }}/>)}</ol>
    </Section>

    <Section id="gs-next" title="Keep going">
      <ul className="gs-grid">{nextLinks.map(link => <li key={link.href}><a className="gs-card gs-tile" href={link.href} target="_blank" rel="noreferrer">
        <h3>{link.label}</h3><p>{link.note}</p><span className="gs-link">Open<ArrowUpRight size={14}/></span>
      </a></li>)}</ul>
    </Section>

    <p className="gs-foot">Commands follow the OpenShell documentation (v0.1.9). If anything here differs, the <a href={INSTALL_URL} target="_blank" rel="noreferrer">official docs</a> are the source of truth.</p>
  </div>;
}
