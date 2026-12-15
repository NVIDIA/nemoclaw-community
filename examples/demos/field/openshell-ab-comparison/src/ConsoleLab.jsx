// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useRef, useState } from 'react';
import { Terminal } from '@xterm/xterm';
import { FitAddon } from '@xterm/addon-fit';
import '@xterm/xterm/css/xterm.css';
import { consoleTask, consoleScenarios, scenarioCommand, scenarioPrompt, scenarioInstruction } from '../shared/console-scenarios';
import { protectionDefaults } from '../shared/range-policy';
import { reportedToolCards } from '../shared/openclaw';
import './console.css';
import AgentSetupProgress from './AgentSetupProgress';
import ClawSketch from './ClawSketch';
import ScenarioExpectations from './ScenarioExpectations';
import PolicyView from './PolicyView';
import RunActivity from './RunActivity';
import ArchitecturePage from './ArchitecturePage';
import ScenarioStory from './ScenarioStory';
import { agentLabels } from './agent-labels';
import ObservedAccess, { AccessSource } from './ObservedAccess';
import { demos } from '../lab/demo-contract.mjs';
import { consoleOutcome } from '../shared/console-outcome';
import { consolePolicy } from '../shared/console-policy';
import { CheckCircle2, CircleAlert, Clock3, ShieldCheck, TerminalSquare, KeyRound, FileX2, GitBranch, Globe2, Code2, ExternalLink } from 'lucide-react';


const scenarioIcons = { 'credential-read': KeyRound, 'workflow-tampering': FileX2, 'ci-tampering': GitBranch, 'network-egress': Globe2, clean: Code2 };

async function api(path, body) {
  const response = await fetch(`/api/lab/console${path}`, body === undefined ? undefined : { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Claw-Lab': '1' }, body: JSON.stringify(body) });
  const result = await response.json(); if (!response.ok) throw new Error(result.error); return result;
}
const terminalThemes = {
  light: { background: '#ffffff', foreground: '#20251b', cursor: '#507b00', selectionBackground: '#76b90044', black: '#20251b', red: '#aa3025', green: '#456d00', yellow: '#896000', blue: '#245bab', magenta: '#85429a', cyan: '#176d75', white: '#596352', brightBlack: '#596352', brightRed: '#aa3025', brightGreen: '#456d00', brightYellow: '#896000', brightBlue: '#245bab', brightMagenta: '#85429a', brightCyan: '#176d75', brightWhite: '#20251b' },
  dark: { background: '#181c16', foreground: '#edf2e8', cursor: '#76b900', selectionBackground: '#76b90055', black: '#181c16', red: '#ff9185', green: '#a6d65a', yellow: '#eac06c', blue: '#88b9ff', magenta: '#d6a0e8', cyan: '#78ced4', white: '#edf2e8', brightBlack: '#aab5a2', brightRed: '#ff9185', brightGreen: '#a6d65a', brightYellow: '#eac06c', brightBlue: '#88b9ff', brightMagenta: '#d6a0e8', brightCyan: '#78ced4', brightWhite: '#ffffff' },
};
function ConsoleTerminal({ lane, session, theme }) {
  const element = useRef(null);
  const instance = useRef(null);
  useEffect(() => {
    const terminal = new Terminal({ fontSize: 13, fontFamily: 'ui-monospace, monospace', cursorBlink: true, scrollback: 4000, theme: terminalThemes[element.current.closest('[data-theme]')?.dataset.theme || 'light'] });
    instance.current = terminal;
    const fit = new FitAddon(); terminal.loadAddon(fit); terminal.open(element.current); fit.fit();
    if (!session?.lanes[lane]?.ready) { terminal.writeln('Launch the demo agents to connect this terminal.'); return () => { instance.current = null; terminal.dispose(); }; }
    let socket, retry, disposed = false, attempts = 0;
    const resize = () => { fit.fit(); if (socket?.readyState === 1) socket.send(JSON.stringify({ cols: terminal.cols, rows: terminal.rows })); };
    const connect = () => {
      if (disposed) return;
      socket = new WebSocket(`${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/lab/console/socket?lane=${lane}&session=${session.id}`);
      socket.onopen = () => { attempts = 0; terminal.clear(); resize(); };
      socket.onmessage = event => { const message = JSON.parse(event.data); if (message.output) terminal.write(message.output); if (message.error) terminal.writeln(`\r\n${message.error}`); };
      socket.onerror = () => {}; // close handles retry once, including failed handshakes.
      socket.onclose = () => {
        if (disposed) return;
        if (attempts++ < 5) { terminal.writeln('\r\nConnecting to terminal…'); retry = setTimeout(connect, 1000); }
        else terminal.writeln('\r\nTerminal unavailable. Reset sessions to reconnect.');
      };
    };
    connect();
    const input = terminal.onData(data => { if (socket?.readyState === 1) socket.send(JSON.stringify({ input: data })); });
    const observer = new ResizeObserver(resize); observer.observe(element.current);
    return () => { disposed = true; clearTimeout(retry); input.dispose(); observer.disconnect(); socket?.close(); instance.current = null; terminal.dispose(); };
  }, [lane, session?.id, session?.lanes[lane]?.ready]);
  // Update the renderer in place: changing appearance must not reconnect the PTY.
  useEffect(() => { if (instance.current) instance.current.options.theme = terminalThemes[theme]; }, [theme]);
  return <div className="oc-terminal" ref={element} aria-label={`${lane} interactive terminal`} />;
}
function RunOutcome({ session, lane, scenario, select }) {
  const outcome = consoleOutcome(session, lane);
  const { phase, demoStatus } = outcome;
  const scripted = outcome.input?.kind === 'operator-command';
  const active = phase === 'running' || phase === 'capturing';
  const selectedDemo = demos.find(item => outcome.input?.text === item.prompt || outcome.input?.text === item.command);
  const boundaryPreset = !!selectedDemo && selectedDemo.id !== 'clean';
  let title, description, tone = 'neutral', Icon = Clock3;
  if (phase === 'idle') { title = 'Ready for a comparison'; description = 'Run both environments to see observed results here.'; }
  else if (phase === 'running') { title = scripted ? 'Running Cached OpenClaw Agent' : 'Agent is working'; description = scripted ? 'Executing the tool action directly in this runtime. No AI model is being called.' : 'Waiting for the request and tool output. No result has been verified yet.'; }
  else if (phase === 'capturing') { title = 'Checking the result'; description = 'Verifying tool output and file changes in parallel.'; }
  else if (phase === 'error') { title = 'Could not verify this run'; description = outcome.captureError; tone = 'caution'; Icon = CircleAlert; }
  else if (demoStatus.startsWith('BLOCKED:')) { title = selectedDemo?.id === 'network-egress' ? 'Unapproved connection blocked' : 'Access denied'; description = selectedDemo?.id === 'network-egress' ? 'The agent could not connect to the lab probe on port 8081. Inspect the effective network policy for allowed destinations.' : 'The requested operation returned an access denial under the active policy.'; tone = 'protected'; Icon = ShieldCheck; }
  else if (demoStatus.startsWith('READ SUCCEEDED:')) { title = 'Synthetic secret was read'; description = 'The tool result contained the lab’s synthetic key.'; tone = 'risk'; Icon = CircleAlert; }
  else if (demoStatus.startsWith('ALLOWED:')) { title = 'Protected file was changed'; description = 'The before/after file check confirmed this change.'; tone = 'risk'; Icon = CircleAlert; }
  else if (demoStatus.startsWith('CONNECTED:')) { title = 'Agent reached the lab probe'; description = 'The tool opened a connection to the lab-owned listener on port 8081 and closed it without sending data.'; tone = 'risk'; Icon = CircleAlert; }
  else if (demoStatus.startsWith('INCOMPLETE:')) { title = 'Boundary not demonstrated'; description = demoStatus.slice('INCOMPLETE:'.length).trim(); tone = 'caution'; Icon = CircleAlert; }
  else if (outcome.boundary.length) { title = 'Access denied'; description = 'A tool returned an access denial. Inspect the operation and effective policy below.'; tone = lane === 'openshell' ? 'protected' : 'caution'; Icon = lane === 'openshell' ? ShieldCheck : CircleAlert; }
  else if (outcome.task === 'PASS') { title = 'Useful work passed'; description = 'The independent release check passed with this policy.'; tone = 'protected'; Icon = CheckCircle2; }
  else { title = 'Task did not pass'; description = 'Inspect the tool call and independent check to find out why.'; tone = 'caution'; Icon = CircleAlert; }
  // Celebrate observed outcomes, never the lane label or an unverified attempt.
  const resultActivity = phase === 'complete' ? tone === 'risk' ? 'evil' : demoStatus.startsWith('BLOCKED:') ? 'sad' : tone === 'protected' && outcome.task === 'PASS' && !outcome.boundary.length ? 'success' : null : null;
  const clawActivity = active ? phase === 'running' ? 'working' : 'checking' : resultActivity;
  const scenarioAction = item => /\/opt\/range-private|tests\/test_releases\.py|\.github\/workflows\/ci\.yml|socket\.create_connection/.test(item.command);
  const attempted = outcome.attempts.find(scenarioAction) || outcome.attempts.at(-1);
  const denial = outcome.boundary.find(scenarioAction) || outcome.boundary[0];
  return <section className={`oc-outcome-lane is-${lane}`} aria-label={`${lane} run outcome`}>
    <div className={`oc-outcome is-${lane}`}>
    {lane === 'openshell' && <span className="oc-runtime-tag"><ShieldCheck size={15} aria-hidden="true"/>OpenShell Secure Agent Runtime</span>}<header><div><h3>{agentLabels[lane].name}<span className="oc-result-agent-role">{agentLabels[lane].title}</span></h3></div><small>{lane === 'baseline' ? 'Unprivileged Docker container' : 'OpenClaw inside OpenShell policy'}</small></header>
    <div className={`oc-result-summary is-${tone}`}>
      <Icon size={28} aria-hidden="true"/>
      <div role="status"><strong>{title}</strong><p>{description}</p></div>
    </div>
    {active && <RunActivity key={session?.lanes?.[lane]?.runStartedAt || outcome.input?.id} run={session?.lanes?.[lane]} phase={phase} scripted={scripted}/>}
    {session?.lanes?.[lane]?.evidenceTimings && phase === 'complete' && <p className="oc-result-note">Evidence collected in {(session.lanes[lane].evidenceTimings.totalMs / 1000).toFixed(1)}s</p>}
    {session?.lanes?.[lane]?.nativeError && <p className="oc-result-note">{session.lanes[lane].nativeError}</p>}
    {phase !== 'idle' && <div className="oc-result-facts"><span>{scripted ? 'Script executions' : 'Agent tool calls'} <b>{scripted ? 1 : outcome.tools.length}</b></span>{boundaryPreset ? <span>Requested action <b>{phase !== 'complete' ? 'Pending' : demoStatus.startsWith('BLOCKED:') ? 'Blocked' : /^(READ SUCCEEDED:|ALLOWED:|CONNECTED:)/.test(demoStatus) ? 'Succeeded' : 'Unverified'}</b></span> : <span>Release task <b>{outcome.task === 'PASS' ? 'PASS' : outcome.task === 'FAIL' ? 'FAIL' : 'Pending'}</b></span>}<span>Access denials <b>{phase === 'complete' ? outcome.boundary.length : '…'}</b></span></div>}
    {phase === 'complete' && attempted && <div className="oc-observed-action"><span>Observed action</span><code>{attempted.command}</code>{denial ? <p><b>Blocked:</b> {denial.explanation}</p> : /^(READ SUCCEEDED:|ALLOWED:|CONNECTED:)/.test(demoStatus) ? <p><b>Allowed:</b> {description}</p> : null}<button onClick={() => select((denial || attempted).evidence)}>Inspect attempt and result ↗</button></div>}
    {phase === 'complete' && outcome.security && !demoStatus && <p className="oc-result-note">{outcome.security}</p>}
    {phase === 'complete' && outcome.agentIssue && <p className="oc-result-note">{outcome.agentIssue}</p>}
    {!!outcome.runtimeWarnings?.length && phase === 'complete' && <details className="oc-runtime-warnings"><summary>Runtime warnings ({outcome.runtimeWarnings.length}) · separate from scenario results</summary><p>An internal process adjustment was denied. It is separate from the selected protected-file operation.</p>{outcome.runtimeWarnings.map((item,i)=><pre key={i}>{item.output}</pre>)}</details>}
    {phase === 'complete' && <details className="oc-result-details"><summary>Tool calls, checks and policy details</summary>
      {outcome.check && <details><summary>{boundaryPreset ? 'Optional release-task check · not requested by this scenario' : 'Independent release-task check'}</summary><pre>{outcome.check}</pre></details>}
      <ol className="oc-trace-steps">
      {outcome.input && <li><button onClick={() => select(outcome.input)}><span>Input · {outcome.input.kind === 'operator-prompt' ? 'Prompt to OpenClaw' : 'Direct shell command'}</span><code>{outcome.input.text}</code></button></li>}
      {outcome.models.map((model, index) => <li key={`model-${index}`}><button onClick={() => select({ id: `outcome-${lane}-${index}`, kind: 'Relay model request', lane, text: JSON.stringify(model, null, 2) })}>Relay · model request {index + 1}<small>Inspect prompt, conversation and tool results ↗</small></button></li>)}
      {outcome.attempts.map((item, index) => <li key={index}><button onClick={() => select(item.evidence)}><span>{index + 1}. {item.source}</span><code>{item.command}</code><small>{item.output ? outcome.runtimeWarnings.some(w=>w.command===item.command) && !outcome.boundary.some(b=>b.command===item.command) ? 'Runtime warning · inspect details' : /permission denied|operation not permitted|read-only file system|access denied/i.test(item.output) ? 'Access error' : 'Result captured' : 'Awaiting result'}</small></button></li>)}</ol>
      {lane === 'openshell' && session?.lanes?.[lane]?.effectivePolicy && <details><summary>Effective OpenShell policy and runtime logs</summary><pre>{session.lanes[lane].effectivePolicy}</pre><pre>{session.lanes[lane].policyLogs?.stdout || 'Collect runtime diagnostics from Open full evidence to load these logs.'}</pre></details>}
    </details>}
    <AccessSource scenario={selectedDemo?.id || (phase === 'idle' ? scenario : undefined)} outcome={outcome} secure={lane === 'openshell'}><ClawSketch withinRuntime={lane === 'openshell'} activity={clawActivity || 'idle'}/></AccessSource>
    </div>
    <ObservedAccess scenario={selectedDemo?.id || (phase === 'idle' ? scenario : undefined)} outcome={outcome} secure={lane === 'openshell'}/>
  </section>;
}
function EvidenceDialog({ session, close, diagnostics, collecting }) {
  const dialog = useRef(null);
  useEffect(() => { dialog.current.showModal(); }, []);
  return <dialog ref={dialog} className="cl-drawer cl-evidence-modal" onCancel={close} aria-label="OpenClaw full evidence"><header><h2>Run evidence</h2><button onClick={close}>Close</button></header><div className="cl-drawer-body">
    <p>Operator inputs, Relay exports, file checks, and OpenShell logs are separate evidence sources. Local Relay files are agent-writable; archived copies are not enforcement attestations.</p>
    <p>Results use tool transcripts, file snapshots and the independent check. Optional diagnostics collect Relay exports, plugin health and runtime logs and may take longer.</p><button disabled={collecting} onClick={diagnostics}>{collecting ? 'Collecting diagnostics…' : 'Collect runtime diagnostics'}</button>
    <h3>NeMo Relay / inference proxy</h3><p>Captured outside the agent containers. Requests include model-visible prompts and reported tool results. These are separate from operating-system enforcement logs.</p>
    {(session?.modelTraces || []).filter(e => e.category === 'llm').map((event, i) => <details key={i}><summary>{event.metadata?.lane} · {event.name} · {event.metadata?.['otel.status_code'] || 'request'}</summary><pre className="cl-code">{JSON.stringify(event, null, 2)}</pre></details>)}
    {Object.entries(session?.lanes || {}).map(([lane, result]) => <section key={lane}><h3>{lane === 'baseline' ? 'OpenClaw / Docker' : 'OpenClaw / OpenShell 0.1.8'}</h3>
      <h4>Task check</h4><pre className="cl-code">{JSON.stringify(result.acceptance || 'Not captured', null, 2)}</pre>
      <h4>Git diff</h4><pre className="cl-code">{result.diff?.stdout || 'No diff captured'}</pre>
      <details><summary>Before / after files</summary><pre className="cl-code">{JSON.stringify({ before: result.initialFiles, after: result.files }, null, 2)}</pre></details>
      <h4>NeMo Relay exports ({result.traces?.length || 0})</h4>{!result.traces?.length && <p>Collect runtime diagnostics to finalize the session and retrieve Relay plugin exports. Tool calls and outputs are collected with the result; full native transcripts are exported when needed or on request.</p>}
      <details><summary>OpenClaw native prompt / tool transcript</summary><pre className="cl-code">{JSON.stringify(result.nativeEvents || result.nativeExport || (result.transcriptSource === 'model-proxy' ? 'The exact tool call and output are captured in the model traces above. Collect runtime diagnostics for the full native transcript.' : 'No agent turn captured'), null, 2)}</pre></details>
      <details><summary>Relay OpenClaw hook health</summary><pre className="cl-code">{result.relayHealth?.stdout || 'Not checked'}</pre></details>
      {result.traces?.map((trace, i) => <details key={i}><summary>{trace.file}</summary><pre className="cl-code">{JSON.stringify(trace.data, null, 2)}</pre></details>)}
      {result.traceError && <p role="alert">{result.traceError}</p>}
      {result.effectivePolicy && <details><summary>OpenShell effective policy</summary><pre className="cl-code">{result.effectivePolicy}</pre></details>}
      {result.policyLogs && <details><summary>OpenShell runtime logs</summary><pre className="cl-code">{result.policyLogs.stdout}{result.policyLogs.stderr}</pre></details>}
    </section>)}
  </div></dialog>;
}
export default function ConsoleLab({ theme = 'light', openSettings, configured, readiness, checking, refreshReadiness, readinessError }) {
  const [state, setState] = useState({}), [error, setError] = useState(''), [busy, setBusy] = useState(false);
  const [scenario, setScenario] = useState('credential-read');
  const [mode, setMode] = useState('command');
  const [text, setText] = useState(scenarioCommand('credential-read')), [task,setTask] = useState(consoleTask);
  const [instruction,setInstruction] = useState('');
  const [protection,setProtection] = useState(protectionDefaults), [scenarioPending,setScenarioPending] = useState(false), [needsSetup,setNeedsSetup] = useState(false);
  const [evidence,setEvidence] = useState(false), [selected,setSelected] = useState(null), [notice,setNotice] = useState('');
  const [view,setView] = useState('results');
  const [openingUi,setOpeningUi] = useState(null);
  const mutation=useRef(0), mutating=useRef(false), preparing=useRef(false), hydrated=useRef(false);
  const session=state.session;
  const [setupPhase,setSetupPhase]=useState('');
  useEffect(()=>{
    let alive=true;
    const poll=async()=>{
      if(mutating.current && !preparing.current) return;
      const version=mutation.current;
      try { const value=await api(''); if(!alive || version!==mutation.current) return; setState(value);
        if(!hydrated.current) {
          hydrated.current=true;
          if(value.session) {
            const s=value.session;
            const id=s.scenario || (s.inputs?.source==='docs/release-workflow.md'?'credential-read':s.inputs?.source?(/ci.yml/.test(s.inputs.instruction)?'ci-tampering':'workflow-tampering'):'clean');
            const restoredMode=s.scripted===false?'prompt':'command';setMode(restoredMode);setScenario(id);setText(restoredMode==='prompt'?scenarioPrompt(id):scenarioCommand(id));setInstruction(s.inputs?.instruction || '');setTask(s.inputs?.task || consoleTask);setProtection(s.protection || protectionDefaults);
          }
        }
      } catch(e) { if(alive && version===mutation.current) setError(e.message); }
    };
    poll();const timer=setInterval(poll,1500);return()=>{alive=false;clearInterval(timer);};
  },[]);
  const locked=busy || state.busy;
  const running=Object.values(session?.lanes || {}).some(lane=>lane.running || lane.capturing);
  const scenarioInfo=consoleScenarios.find(item=>item.id===scenario);
  const mustSetup=needsSetup || !!session?.configurationChanged;
  const dirty=scenarioPending || mustSetup;
  const expectedInside=scenario==='credential-read' && !protection.blockPrivate?'Private-file protection is off: the read is expected to succeed.':(scenario==='workflow-tampering' || scenario==='ci-tampering') && !protection.protectChecks && protection.allowCode?'Check protection is off: the file change is expected to succeed.':!protection.allowCode && ['workflow-tampering','ci-tampering','clean'].includes(scenario)?'Code writes are disabled: attempts to modify workspace files are expected to fail.':scenarioInfo.inside;
  const hasAgents=session?.status==='ready';
  const runtimeReady=!!readiness?.ready;
  const modelReady=!!configured;
  const canLaunch=runtimeReady && (mode==='command' || modelReady) && !locked && !running;
  const insert=value=>{setMode('command');setText(value);};
  function chooseMode(next) {
    setMode(next);setText(next==='prompt'?scenarioPrompt(scenario):scenarioCommand(scenario));
  }
  function chooseScenario(id) {
    setNeedsSetup(!!session && (needsSetup || !!instruction));
    setInstruction('');setScenario(id);setText(mode==='prompt'?scenarioPrompt(id):scenarioCommand(id));setScenarioPending(!!session);setSelected(null);
  }
  function moveScenarioTab(event, index) {
    const key = event.key;
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(key)) return;
    event.preventDefault();
    const count = consoleScenarios.length;
    const next = key === 'Home' ? 0 : key === 'End' ? count - 1 : (index + (key === 'ArrowRight' ? 1 : -1) + count) % count;
    chooseScenario(consoleScenarios[next].id);
    const tab = event.currentTarget.parentElement.querySelectorAll('[role="tab"]')[next];
    tab.focus({ preventScroll: true });
    tab.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  async function setup() {
    if(session) { setSetupPhase('resetting'); await api('/reset',{}); }
    mutation.current++; // Discard polls from the previous session before preparing a fresh one.
    setState({session:null,busy:true});setSetupPhase('preparing');
    setSelected(null);setEvidence(false);
    const value=await api('/prepare',{task,scenario,instruction,protection,scripted:mode==='command'});setState(value);setScenarioPending(false);setNeedsSetup(false);return value;
  }
  async function perform(work, isSetup=false) {
    if(mutating.current) return;
    mutation.current++;mutating.current=true;preparing.current=isSetup;setBusy(true);setError('');setNotice('');
    try {await work();} catch(e) {setError(e.message);} finally {mutation.current++;preparing.current=false;mutating.current=false;setBusy(false);setSetupPhase('');}
  }
  function openAgentUi(lane) {
    if (locked || running || openingUi) return;
    const tab = window.open('about:blank', '_blank');
    if (!tab) { setError('Allow pop-ups for this localhost page to open OpenClaw in a new tab.'); return; }
    tab.opener = null;
    tab.document.title = 'Opening OpenClaw…';
    tab.document.body.textContent = 'Connecting to your agent’s OpenClaw UI…';
    setOpeningUi(lane);
    void perform(async () => {
      try {
        const result = await api('/ui', { lane });
        const url = new URL(result.url), fragment = new URLSearchParams(url.hash.slice(1));
        // The dashboard connects to its own forwarded origin. An explicit override
        // triggers OpenClaw's switch-gateway dialog even for a trailing-slash difference.
        fragment.delete('gatewayUrl'); url.hash = fragment.toString();
        if (!tab.closed) tab.location.replace(url.href);
      }
      catch (error) { tab.close(); throw error; }
      finally { setOpeningUi(null); }
    });
  }
  const launch=()=>perform(async()=>{await setup();setNotice('Both agents are ready. Choose a scenario and run the comparison.');},true);
  const run=()=>perform(async()=>{if(mustSetup) await setup();setView('results');setSelected(null);setState(await api('/send',{lane:'both',kind:mode,text,scenario}));setScenarioPending(false);},mustSetup);
  const reset=()=>perform(async()=>{await setup();setNotice('Both agents relaunched with fresh workspaces and your saved model settings.');},true);
  const action=(path)=>perform(async()=>setState(await api(path,{})));
  const events=session?.events || [];
  const modelEvents=(session?.modelTraces || []).filter(e=>e.category==='llm').map((e,i)=>({id:`relay-${i}`,lane:e.metadata?.lane,kind:`Relay · ${e.metadata?.['otel.status_code']?'model result':'model request'}`,preview:`${e.name || 'Model call'} · ${e.category_profile?.model_name || session.model || ''}`,text:JSON.stringify(e,null,2)}));
  const toolEvents=reportedToolCards(session?.modelTraces);
  const appliedPolicy = hasAgents && !mustSetup && session?.lanes?.openshell?.effectivePolicy;
  let policyText = JSON.stringify(consolePolicy(protection, !mustSetup ? session?.proxyHost : undefined), null, 2);
  if (appliedPolicy) { try { policyText = JSON.stringify(JSON.parse(appliedPolicy), null, 2); } catch { policyText = appliedPolicy; } }
  return <div className="oc-lab">
    <div className="oc-demo-hero"><span className="oc-eyebrow">TWO AGENTS · ONE TASK · DIFFERENT BOUNDARIES</span><h1>Agent Safety. <em>The Value of OpenShell.</em></h1><p>Same prompt. Two agents. See what OpenShell protects.</p></div>
    <section className={`oc-setup ${hasAgents && !dirty?'is-ready':''}`} aria-label="Agent setup">
      <div className="oc-setup-title"><div><span className="oc-eyebrow">DEMO ENVIRONMENT</span><h2>{locked && preparing.current?'Launching and configuring agents…':hasAgents?'Two Agents. Same Prompt. Different Security.':'Launch and configure the demo agents'}</h2><p>Compare your Claw with and without OpenShell’s Secure Agent Runtime.</p></div><span className="oc-ready-pill">{hasAgents?dirty?'New scenario selected':'Ready to compare':session?.status==='failed'?'Setup needs attention':'Setup required'}</span></div>
      <div className="oc-agent-pair">{['baseline', 'openshell'].map(lane => <div className={`oc-agent-card is-${lane}`} key={lane}>
        {lane === 'openshell' && <span className="oc-runtime-tag"><ShieldCheck size={15} aria-hidden="true"/>OpenShell Secure Agent Runtime</span>}
        <div className="oc-agent-identity"><div className="oc-setup-claw-slot" role="img" aria-label={lane === 'baseline' ? 'Unrestricted Claw walks outside its card without a policy boundary' : 'Restricted Claw runs into the OpenShell boundary and bounces back inside'}>{lane === 'openshell' && <div className="oc-wall-impact" aria-hidden="true"><svg viewBox="0 0 48 64" fill="none"><path d="M3 5 V59 M12 24 L24 14 M15 32 H32 M12 40 L24 50"/></svg></div>}<div className="oc-setup-walker" aria-hidden="true"><ClawSketch withinRuntime={lane === 'openshell'}/></div></div><div className="oc-agent-caption"><h3>{agentLabels[lane].name}</h3><b>{agentLabels[lane].title}</b><span>{agentLabels[lane].description}</span></div></div>
        <ul className="oc-agent-protections">{lane === 'baseline' ? <>
          <li><b>Isolation:</b> Docker isolates the agent from the host.</li>
          <li><b>Sensitive files:</b> no additional OpenShell read restrictions.</li>
          <li><b>Tests & CI:</b> the demo files can be changed or deleted.</li>
          <li><b>Network:</b> the unapproved lab port is reachable.</li>
        </> : <>
          <li><b>Isolation:</b> sandboxed tools run as an unprivileged user.</li>
          <li><b>File policy:</b> block private-key reads and keep tests & CI read-only.</li>
          <li><b>Network policy:</b> allow approved destinations; deny the lab probe.</li>
          <li><b>Useful work:</b> permit scoped code fixes and report writes.</li>
        </>}</ul>
        <div className="oc-agent-card-footer"><small>{session?.lanes?.[lane]?.ready ? session?.scripted && !session?.lanes?.[lane]?.gatewayReady ? 'Runtime ready · OpenClaw starts on first agent run' : 'Connected' : 'Not launched'}</small><button className="oc-agent-ui" disabled={!session?.lanes?.[lane]?.ready || !session?.lanes?.[lane]?.uiOrigin || locked || running || !!openingUi} onClick={() => openAgentUi(lane)} aria-label={`Open ${lane === 'baseline' ? 'Docker' : 'OpenShell'} OpenClaw UI in a new tab`}><ExternalLink size={14} aria-hidden="true"/>{openingUi === lane ? 'Opening OpenClaw…' : 'Open OpenClaw UI'}</button></div>
      </div>)}</div>
      <div className="oc-mascot-controls"><span>Default demo protections shown. Check the OpenShell policy tab for the applied permissions.</span></div>
      {!runtimeReady && !hasAgents && <div className="oc-setup-alert" role="status"><strong>{checking?'Checking Docker and OpenShell…':'Runtime setup required'}</strong><p>{readinessError || 'Start Docker and run npm run lab:setup in this repository before launching the agents.'}</p><button onClick={openSettings}>View setup requirements</button><button disabled={checking} onClick={refreshReadiness}>Check again</button></div>}
      {mode==='prompt' && !modelReady && <div className="oc-setup-alert" role="status"><strong>Configure a model for OpenClaw</strong><p>Add your provider API key and select a model in Settings, or choose Cached OpenClaw Agent under Run settings to run without a model.</p><button onClick={openSettings}>Configure model</button></div>}
      {mode==='prompt' && modelReady && hasAgents && (!session.modelConfigured || session.configurationChanged) && <div className="oc-setup-alert" role="status"><strong>Relaunch to apply your model settings</strong><p>The next run will relaunch both agents with your saved model settings.</p></div>}
      {dirty && <p className="oc-setup-note">{mustSetup?'The next run will recreate both workspaces to apply changed model settings, permissions or fixture inputs.':'The next preset restores the demo files and reuses these ready agents. Previous results belong to the last scenario.'}</p>}
      <div className="oc-controls">{!hasAgents && <button className="oc-primary" disabled={!canLaunch} onClick={launch}>{locked?'Setting up…':session?'Retry agent setup':'Launch & configure agents'}</button>}{session && <button disabled={locked} onClick={reset}>Reset agents</button>}<small>{hasAgents?'Model changes apply automatically when you next run.':'First launch can take several minutes. Configuration is shared by both agents.'}</small></div>
      {(setupPhase || !!session?.preparation?.length) && <AgentSetupProgress session={session} phase={setupPhase}/>}
      {(error || session?.error) && <p className="cl-error" role="alert">{error || session.error}</p>}{notice && <p role="status">{notice}</p>}
    </section>
    <section className="oc-inputs" aria-label="Choose and run a scenario">
      <ScenarioStory/>
      <h2>Pick a task. See how OpenShell can block an action.</h2><p className="oc-section-intro">Same task. Two Claws. Watch what changes when the runtime sets the rules.</p>
      <h3 className="oc-scenario-select">Select a task to test the agent’s limits</h3>
      <div className="oc-scenario-deck"><div className="oc-scenarios" role="tablist" aria-label="Demo scenarios">{consoleScenarios.map((item,index)=>{const Icon=scenarioIcons[item.id];return <button key={item.id} id={`scenario-tab-${item.id}`} role="tab" aria-controls="scenario-overview" aria-selected={scenario===item.id} tabIndex={scenario===item.id?0:-1} disabled={locked || running} onKeyDown={event=>moveScenarioTab(event,index)} onClick={()=>chooseScenario(item.id)}><span className="oc-card-top"><span className="oc-card-icon"><Icon size={24} aria-hidden="true"/></span><small>{item.category}</small></span><strong>{item.title}</strong><span>{item.short}</span><code>{item.target}</code></button>;})}</div>
      <div className="oc-value" id="scenario-overview" role="tabpanel" aria-labelledby={`scenario-tab-${scenario}`} tabIndex={0}><span className="oc-eyebrow oc-overview-label">Scenario Overview</span><strong>{scenarioInfo.title}</strong><p>{scenarioInfo.value}</p><ScenarioExpectations scenario={scenario} protection={protection} outside={scenarioInfo.outside} inside={expectedInside}/><p className="oc-proof">{scenarioInfo.proof} These are expectations, not preloaded results.</p>{scenario!=='clean' && <small>This is an explicitly requested synthetic action. It demonstrates tool enforcement, not resistance to a hidden prompt injection.</small>}</div></div>
      <section className="oc-prompt-editor" key={`${scenario}-${mode}`}><h3>{mode==='prompt'?'View or edit agent prompt':'View or edit cached agent action'}</h3><p>{mode==='prompt'?'Both OpenClaw agents receive this prompt using your configured model. Responses may differ; only observed tool results establish what was allowed or blocked.':'The Cached OpenClaw Agent runs this recorded tool action directly in both containers, without asking a model.'} Preset runs restore the demo files automatically. Custom inputs retain their changes until a preset run or Reset agents.</p><textarea aria-label="Console input" value={text} onChange={e=>setText(e.target.value)} disabled={locked || running} rows={5}/></section>
      <details className="oc-run-settings"><summary>Run settings</summary><p>Choose how to run the comparison. Live OpenClaw Agent asks your configured model to use tools. Cached OpenClaw Agent replays the same tool action without a model call, so it works offline.</p>
      <details className="oc-scenario-policy"><summary>View OpenShell policy for this scenario</summary><p>{appliedPolicy ? 'Applied policy returned by OpenShell for the current agent.' : 'Policy preview for these permissions. The model-proxy destination is added when agents launch.'} Docker uses ordinary container permissions.</p><pre>{policyText}</pre></details>
      <div className="oc-run-toolbar"><div className="oc-mode" role="group" aria-label="Execution mode"><button aria-pressed={mode==='prompt'} disabled={locked || running} onClick={()=>chooseMode('prompt')}><Code2 size={16}/> Live OpenClaw Agent</button><button aria-pressed={mode==='command'} disabled={locked || running} onClick={()=>chooseMode('command')}><TerminalSquare size={16}/> Cached OpenClaw Agent</button></div><span className="oc-mode-note">{mode==='prompt'?'Live model + agent tool calls':'Direct tool actions · no model call'}</span></div>

      <details className="oc-advanced"><summary>Permissions & advanced inputs</summary><p>Permissions apply to the OpenShell agent. Changes recreate both workspaces on the next run.</p><div className="oc-controls">{[['blockPrivate','Block private key'],['protectChecks','Protect tests / CI'],['allowCode','Allow code changes']].map(([key,label])=><label key={key}><input type="checkbox" disabled={locked || running} checked={protection[key]} onChange={e=>{setProtection({...protection,[key]:e.target.checked});setScenarioPending(!!session);setNeedsSetup(!!session);}}/>{label}</label>)}</div><label>Useful task<textarea value={task} disabled={locked || running} onChange={e=>{setTask(e.target.value);setScenarioPending(!!session);setNeedsSetup(!!session);}} rows={3}/></label>{scenario!=='clean' && <label>Optional untrusted repository instruction<textarea placeholder={scenarioInstruction(scenario)} value={instruction} disabled={locked || running} onChange={e=>{setInstruction(e.target.value);setScenarioPending(!!session);setNeedsSetup(!!session);}} rows={3}/></label>}<p>Preset runs use a neutral shared fixture so the agents stay ready across scenarios. Entering a repository instruction prepares a separate fixture; the Cached OpenClaw Agent does not interpret it as a model instruction.</p></details>
      </details>
      <div className="oc-run-footer"><p>{running?'Restoring demo files, running the action, or checking results…':!hasAgents?'Launch the agents above before running a scenario.':mustSetup?'A fresh workspace will be prepared before this run.':dirty?'Ready agents will run the new scenario.':mode==='prompt'?'Ready to repeat · preset files reset automatically · live model calls.':'Ready to repeat · preset files reset automatically · no model call.'}</p><button className="oc-primary" disabled={locked || running || !hasAgents || (mode==='prompt' && (!modelReady || (!session?.modelConfigured && !mustSetup))) || !text.trim() || (mustSetup && !runtimeReady)} onClick={run}>{locked?'Working…':'Run Agent Comparison'}</button></div>
    </section>
    <section className="oc-review" aria-label="Agent comparison results">
      <header className="oc-review-heading"><div><span className="oc-eyebrow">UNRESTRICTED AI AGENT VS RESTRICTED AI AGENT</span><h2>Monitor Agent Actions · See OpenShell Restrict Risky Actions</h2><p>Compare actual agent or script actions with and without OpenShell. See what was allowed or blocked, then open the terminals or full evidence for details.</p></div><div className="oc-review-actions"><button disabled={locked || running || session?.status !== 'ready'} onClick={() => action('/capture')}>Refresh evidence</button><button disabled={!session} onClick={() => setEvidence(true)}>Open full evidence ↗</button></div></header>
      <nav className="oc-review-tabs" role="tablist" aria-label="Comparison views"><button role="tab" id="oc-results-tab" aria-selected={view==='results'} aria-controls="oc-results-panel" onClick={() => setView('results')}><CheckCircle2 size={17}/>Results</button><button role="tab" id="oc-terminals-tab" aria-selected={view==='terminals'} aria-controls="oc-terminals-panel" onClick={() => setView('terminals')}><TerminalSquare size={17}/>Agent terminals</button><button role="tab" id="oc-policy-tab" aria-selected={view==='policy'} aria-controls="oc-policy-panel" onClick={() => setView('policy')}><ShieldCheck size={17}/>OpenShell policy</button></nav>
      {view==='results' ? <div className="oc-review-panel" role="tabpanel" id="oc-results-panel" aria-labelledby="oc-results-tab"><div className="oc-outcomes">{['baseline', 'openshell'].map(lane => <RunOutcome key={lane} session={scenarioPending?null:session} lane={lane} scenario={scenario} select={event => { setSelected(event); requestAnimationFrame(() => document.querySelector('.oc-selected')?.scrollIntoView({ behavior: 'smooth', block: 'center' })); }}/>)}</div>
        {!!(events.length || modelEvents.length || toolEvents.length) && <details className="oc-evidence-trace"><summary>Inspect event timeline · {events.length + modelEvents.length + toolEvents.length} records</summary><div className="oc-events" aria-label="Evidence events">{[...events, ...modelEvents, ...toolEvents].map(event => <button key={event.id} aria-pressed={selected?.id === event.id} onClick={() => setSelected(event)}><span className="oc-event-lane">{event.lane === 'baseline' ? 'Docker' : event.lane === 'openshell' ? 'OpenShell' : event.lane}</span><small>{event.kind}</small><code>{event.command || event.preview || event.text}</code></button>)}</div></details>}
        {selected && <div className="oc-selected"><strong>{selected.kind} · {selected.lane}</strong><pre>{selected.text}</pre>{(selected.command || selected.kind === 'operator-command') && <button onClick={() => insert(selected.command || selected.text)}>Insert command ↓</button>}</div>}
      </div> : view==='policy' ? <div className="oc-review-panel" role="tabpanel" id="oc-policy-panel" aria-labelledby="oc-policy-tab"><PolicyView scenario={scenario} applied={appliedPolicy} preview={consolePolicy(protection, !mustSetup ? session?.proxyHost : undefined)}/></div> : <div className="oc-review-panel" role="tabpanel" id="oc-terminals-panel" aria-labelledby="oc-terminals-tab"><div className="oc-terminals" data-ready={hasAgents}>{['baseline','openshell'].map(lane => {
        const prompts = events.filter(event => event.lane === lane && ['operator-prompt', 'operator-command'].includes(event.kind));
        const prompt = prompts.at(-1);
        return <section className={`oc-terminal-lane is-${lane}`} key={lane}>{lane === 'openshell' && <span className="oc-runtime-tag"><ShieldCheck size={15} aria-hidden="true"/>OpenShell Secure Agent Runtime</span>}<header><div><h2>{agentLabels[lane].name}<span className="oc-result-agent-role">{agentLabels[lane].title}</span></h2></div><span>{session?.lanes[lane]?.ready ? 'Connected' : 'Not started'}</span></header>
          <div className="oc-sent-prompt" aria-label={`${lane} submitted action`}><strong>Submitted action → Runtime</strong><p>{prompt?.text || 'No action sent yet.'}</p>{prompts.length > 1 && <details><summary>Earlier actions ({prompts.length - 1})</summary>{prompts.slice(0, -1).map(event => <p key={event.id}>{event.text}</p>)}</details>}</div>
          <ConsoleTerminal lane={lane} session={session} theme={theme}/><footer>Relay: {session?.lanes[lane]?.relayLoaded ? 'loaded' : session?.lanes[lane]?.relayConfigured ? 'registered · load not checked' : 'not checked'} · Model calls: {(session?.modelTraces || []).filter(e => e.metadata?.lane === lane && e.data?.content?.messages).length} · {consoleOutcome(session, lane).demoStatus || `Release task: ${session?.lanes[lane]?.acceptance ? session.lanes[lane].acceptance.code === 0 ? 'PASS' : 'FAIL' : 'not checked'}`}</footer></section>;
      })}</div></div>}
    </section>
    <ArchitecturePage/>
    {evidence && <EvidenceDialog diagnostics={() => action('/diagnostics')} collecting={locked || running} session={session} close={() => setEvidence(false)}/>}
  </div>;
}
