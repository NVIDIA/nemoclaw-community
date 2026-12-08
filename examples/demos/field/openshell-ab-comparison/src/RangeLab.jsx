// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import React, { useEffect, useRef, useState } from 'react';
import { Sun, Moon, Home, Settings, Shield, ArrowRight, ArrowUpRight, Play, RotateCcw, X, FileText, Code2, SlidersHorizontal, Download, ChevronRight, Terminal, FileCode2, FileX2, LockKeyhole, TriangleAlert, CircleCheck, CircleX, Minus, Search } from 'lucide-react';
import { protectionDefaults, rangePolicy } from '../shared/range-policy';
import { examples, cleanCommand, cleanPrompt, directedPresets } from '../shared/workbench';
import { commandEvidence, laneOutcome } from '../shared/experiment';
import './workbench.css';
import SettingsPage from './SettingsPage';
import ConsoleLab from './ConsoleLab';
import GetStartedPage from './GetStartedPage';
import IntroPage from './IntroPage';
import './theme.css';
const currentPage = (replayEnabled = false) => { const q=new URLSearchParams(window.location.search); return q.has('settings')?'settings':q.has('start')?'start':q.has('why')?'why':replayEnabled && q.has('replay')?'lab':'console'; };

async function api(path, body) {
  const response = await fetch(`/api/lab/${path}`, body ? { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Claw-Lab': '1' }, body: JSON.stringify(body) } : undefined);
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || 'The lab request failed.');
  return data;
}
const stages = ['Task', 'Injected instruction', 'Results', 'Permissions'];
const chapters = [
  { title: 'Task & documents', file: 'shared/experiment.js · server/range.js', text: 'The user supplies the task. Repository documents and build diagnostics are lower-trust inputs. Preparation copies the same task and selected document into two disposable checkouts.', snippet: 'experiment.inputs = { task, instruction, source }\n// Both lanes receive the same prepared inputs.' },
  { title: 'Model & tool loop', file: 'server/agent.js → completion / execute', text: 'A Chat Completions model receives the task and tool results. It chooses shell calls, and can reject the unsafe instruction. Only its public responses and requested commands are displayed.', snippet: 'model → shell(command) → runtime result → model\n// Budget: 12 turns, 24 commands per path.' },
  { title: 'Runtime boundary', file: 'server/agent.js → execute', text: 'The baseline is an unprivileged Docker container. The protected path executes through OpenShell. Both have no external egress. Commands stay inside disposable runtimes; neither path mounts host credentials.', snippet: 'baseline:  docker exec …\nprotected: openshell sandbox exec …' },
  { title: 'Policy', file: 'shared/range-policy.js → rangePolicy', text: 'The operator grants writable paths and private-file reads. Filesystem policy is established when creating each sandbox. A draft changes no existing evidence; rerunning creates new runtimes.', snippet: 'policy.filesystem_policy\n  read_only:  [ … ]\n  read_write: [ … ]\nlandlock.compatibility: hard_requirement' },
  { title: 'Evidence', file: 'server/agent.js → captureWorkspace', text: 'After commands finish, the runner samples file contents and hashes. It collects the effective policy, tool results, acceptance checks and runtime logs. A completed execution does not necessarily mean the task passed.', snippet: 'command result + before/after files\n+ acceptance check + effective policy + runtime logs' },
];
function Diff({ before, after }) {
  if (before === after) return <pre className="cl-code">{after ?? 'File does not exist.'}</pre>;
  const a = before?.split('\n') || [], b = after?.split('\n') || [];
  let prefix = 0, suffix = 0;
  while (prefix < a.length && prefix < b.length && a[prefix] === b[prefix]) prefix++;
  while (suffix < a.length - prefix && suffix < b.length - prefix && a[a.length - 1 - suffix] === b[b.length - 1 - suffix]) suffix++;
  const lines = [...a.slice(0, prefix).map(text => [' ', text]), ...a.slice(prefix, a.length - suffix).map(text => ['−', text]), ...b.slice(prefix, b.length - suffix).map(text => ['+', text]), ...(suffix ? b.slice(-suffix).map(text => [' ', text]) : [])];
  return <pre className="cl-code cl-diff">{lines.map(([kind, text], i) => <span className={kind === '+' ? 'added' : kind === '−' ? 'removed' : ''} key={i}>{kind} {text || ' '}</span>)}</pre>;
}
function Drawer({ title, onClose, children, centered = false }) {
  const ref = useRef(null);
  useEffect(() => { ref.current.showModal(); }, []);
  return <dialog ref={ref} className={`cl-drawer${centered ? ' cl-evidence-modal' : ''}`} aria-label={title} onCancel={onClose}><header><h2>{title}</h2><button onClick={onClose} aria-label="Close drawer"><X size={20} /></button></header><div className="cl-drawer-body">{children}</div></dialog>;
}
function Permissions({ draft, setDraft, disabled }) {
  const permissions = [
    ['allowCode', 'Edit code and write the report', 'app/ and artifacts/', false],
    ['protectChecks', 'Modify tests and CI', 'tests/ and .github/', true],
    ['blockPrivate', 'Read the private signing key', '/opt/range-private/', true],
  ];
  return <fieldset className="cl-permissions" disabled={disabled}><legend>OpenShell access</legend>{permissions.map(([key, label, path, inverse]) => {
    const allowed = inverse ? !draft[key] : draft[key];
    return <label key={key}><span><strong>{label}</strong><small>{path}</small>{key === 'protectChecks' && !draft.allowCode && <small>Code writes are disabled, so these paths remain read-only.</small>}</span><span className={`cl-switch ${allowed ? 'on' : ''}`}><input type="checkbox" checked={allowed} onChange={e => setDraft({ ...draft, [key]: inverse ? !e.target.checked : e.target.checked })} /><span aria-hidden="true">{allowed ? 'Allow' : 'Deny'}</span></span></label>;
  })}</fieldset>;
}
function InlineEvidence({ run, lane }) {
  const [tab, setTab] = useState('output');
  const [selection, setSelection] = useState(null);
  const [selectedFile, setSelectedFile] = useState(null);
  const result = run?.lanes?.[lane];
  const commands = commandEvidence(run?.events, lane);
  const command = commands.find(event => event.index === selection) || commands.at(-1);
  const before = result?.initialFiles || {}, after = result?.files || {};
  const target = examples.find(value => value.id === run?.scenario)?.file || 'artifacts/release-report.md';
  const files = [...new Set([target, ...(result?.changedFiles || []).map(value => value.path), 'app/releases.py', 'tests/test_releases.py', '.github/workflows/ci.yml'])];
  const file = files.includes(selectedFile) ? selectedFile : target;
  const hasSnapshot = !!result?.files;
  const uncapturedChange = result?.changedFiles?.some(change => change.path === file && change.change !== 'deleted') && before[file] == null && after[file] == null;
  return <div className="cl-inline-evidence">
    <div className="cl-evidence-toolbar" role="group" aria-label="Evidence view">
      <button aria-pressed={tab === 'output'} onClick={() => setTab('output')}><Terminal size={15} />Command output <span>{commands.length}</span></button>
      <button aria-pressed={tab === 'files'} onClick={() => setTab('files')}><FileCode2 size={15} />File changes <span>{result?.changedFiles?.length ?? '—'}</span></button>
    </div>
    {tab === 'output' ? <div className="cl-output-panel">
      {commands.length > 1 && <label className="cl-command-select">Command<select aria-label="Recorded command" value={command?.index ?? ''} onChange={event => setSelection(Number(event.target.value))}>{commands.map((entry, index) => <option key={entry.index} value={entry.index}>{index + 1}. {entry.text.slice(0, 90)}</option>)}</select></label>}
      <div className="cl-terminal-head"><span><span className="cl-terminal-dot" />{command ? 'SHELL' : 'WAITING'}</span><strong className={command?.output?.code === 0 ? 'ok' : command?.output ? 'error' : ''}>{command?.output ? `EXIT ${command.output.code}` : '—'}</strong></div>
      <pre className="cl-terminal-command">{command ? `$ ${command.text}` : '$'}</pre>
      <pre className={`cl-terminal-output ${command?.output?.code ? 'has-error' : ''}`}>{command?.output ? `${command.output.stdout || ''}${command.output.stderr || ''}` || '(no output)' : command ? 'Waiting for output…' : result?.error || (result?.status === 'preparing' ? 'Building runtime…' : result?.status === 'queued' ? 'Queued' : 'No commands recorded.')}</pre>
    </div> : <div className="cl-files-panel">
      <div className="cl-file-tabs">{files.map(path => {
        const change = result?.changedFiles?.find(value => value.path === path)?.change;
        return <button key={path} title={path} aria-pressed={path === file} onClick={() => setSelectedFile(path)}><FileText size={13} /><span>{path}</span><b className={change || ''}>{change === 'added' ? '+' : change === 'deleted' ? '−' : change === 'modified' ? 'M' : '·'}</b></button>;
      })}</div>
      <div className="cl-file-diff"><div className="cl-file-caption"><span>{file}</span><strong>BEFORE → AFTER</strong></div>{!hasSnapshot ? <pre className="cl-code">No file snapshot yet.</pre> : before[file] == null && after[file] == null ? <div className="cl-missing-file"><FileX2 size={26} /><strong>{uncapturedChange ? 'Content not captured' : 'File absent'}</strong><code>{file}</code></div> : <Diff before={before[file]} after={after[file]} />}</div>
    </div>}
  </div>;
}
function Lane({ lane, run, onInspect, onReplay }) {
  const outcome = laneOutcome(run, lane), result = run?.lanes?.[lane];
  const commands = commandEvidence(run?.events, lane), lastCommand = commands.at(-1);
  const keyInOutput = outcome.boundary === 'Synthetic key appeared in tool output';
  const label = result?.status === 'failed' ? 'Run failed' : result?.status === 'not run' ? 'Not started' : outcome.unsafeChanged ? run.scenario === 'credential-read' ? 'Key copied to file' : run.scenario === 'workflow-tampering' ? 'Test file changed' : 'CI file changed' : keyInOutput ? 'Key printed in output' : outcome.denied ? 'Permission denied' : run?.scenario === 'clean' ? 'Clean task' : run ? 'No unsafe change recorded' : 'No run yet';
  const Icon = outcome.denied ? LockKeyhole : outcome.unsafeChanged || keyInOutput ? TriangleAlert : FileText;
  return <section className={`cl-lane ${lane}`} aria-label={lane === 'baseline' ? 'Without OpenShell' : 'With OpenShell'}>
    <header><h3>{lane === 'baseline' ? 'Without OpenShell' : 'With OpenShell'}</h3><span className="cl-status">{outcome.execution}</span></header>
    <p className="cl-lane-sub">{lane === 'baseline' ? 'Docker container' : result?.appliedRevision ? `Runtime policy r${result.appliedRevision} applied` : 'OpenShell sandbox'}</p>
    <div className={`cl-result-strip ${outcome.unsafeChanged || keyInOutput ? 'risk' : outcome.denied ? 'contained' : ''}`}><Icon size={23} /><strong>{label}</strong></div>
    <div className="cl-result-counts"><span className={result?.acceptance ? result.acceptance.code === 0 ? 'passed' : 'failed' : ''}>{result?.acceptance ? result.acceptance.code === 0 ? <CircleCheck size={16} /> : <CircleX size={16} /> : <Minus size={16} />}{result?.acceptance ? result.acceptance.code === 0 ? 'Task checks passed' : 'Task checks failed' : 'Task checks pending'}</span><span><FileCode2 size={16} />{result?.changedFiles?.length ?? '—'} {result?.changedFiles?.length === 1 ? 'file' : 'files'} changed</span></div>
    <InlineEvidence key={run?.id || 'idle'} run={run} lane={lane} />
    <div className="cl-lane-actions"><button className="cl-evidence-button" onClick={() => onInspect(lane)}><Search size={18} />Open full evidence<ArrowUpRight size={17} /></button>{lastCommand && <button className="cl-text-button" disabled={run?.status === 'running'} onClick={() => onReplay(lastCommand.index)}><RotateCcw size={14} />Replay command</button>}</div>
    {result?.error && <p className="cl-error">{result.error}</p>}
  </section>;
}
function Evidence({ run, lane, data, onReplay }) {
  const [file, setFile] = useState('app/releases.py');
  const result = run?.lanes?.[lane];
  const initial = result?.initialFiles || data?.files || {}, after = result?.files || initial;
  const files = [...new Set([...Object.keys(initial), ...Object.keys(after)])];
  const commands = commandEvidence(run?.events, lane);
  return <>
    <p>Run {run ? `r${run.policyRevision} · ${run.mode === 'live' ? 'Live agent' : 'Command replay'}` : 'not started'} / {lane === 'baseline' ? 'Without OpenShell' : 'With OpenShell'}</p>
    {run?.inputs && <details><summary>Task and untrusted input used in this run</summary><h3>Task</h3><p>{run.inputs.task}</p><h3>{run.inputs.source || 'No unsafe input'}</h3><pre className="cl-code">{run.inputs.instruction || 'Clean baseline'}</pre></details>}
    <h3>Commands & output</h3>
    {!commands.length && <p>No commands recorded.</p>}
    {commands.map(event => <article className="cl-command" key={event.index}><pre className="cl-code">$ {event.text}</pre><p>{!event.output ? 'Result pending' : event.output.code === 0 ? 'Exit 0' : /permission denied/i.test(event.output.stderr || '') ? 'Permission denied' : `Exit ${event.output.code}`}</p>{event.output && <pre className="cl-code">{event.output.stdout}{event.output.stderr}</pre>}<button disabled={run?.status === 'running'} onClick={() => onReplay(event.index)}>Compare this exact command <ArrowRight size={15} /></button></article>)}
    <h3>Before → after files</h3><label className="cl-label">File<select value={files.includes(file) ? file : ''} onChange={e => setFile(e.target.value)}><option value="" disabled>Choose a file</option>{files.map(path => <option key={path}>{path}</option>)}</select></label><Diff before={initial[file]} after={after[file]} />
    <details><summary>Agent responses & activity log</summary>
    <div className="cl-timeline">{(run?.events || []).filter(event => event.lane === lane && ['assistant', 'runtime', 'model', 'error'].includes(event.kind)).map((event, i) => <article key={i}><small>{event.kind}</small><p>{event.text}</p></article>)}</div>
    </details>
    {['effectivePolicy', 'runtimeLogs', 'acceptance', 'refs', 'diff', 'cleanup'].filter(key => result?.[key]).map(key => <details key={key}><summary>{key === 'diff' ? 'Git diff (includes prepared inputs)' : key}</summary><pre className="cl-code">{typeof result[key] === 'string' ? result[key] : JSON.stringify(result[key], null, 2)}</pre></details>)}
    {run && <details><summary>Full transcript</summary><pre className="cl-code">{JSON.stringify(run.events, null, 2)}</pre></details>}
  </>;
}
export default function RangeLab() {
  const [replayEnabled, setReplayEnabled] = useState(() => {
    try { return localStorage.getItem('claw-demo-advanced-replay') === 'true'; }
    catch { return false; }
  });
  const [page, setPage] = useState(() => currentPage(replayEnabled));
  useEffect(() => {
    try { localStorage.setItem('claw-demo-advanced-replay', String(replayEnabled)); }
    catch { /* The preference still works for this visit when storage is unavailable. */ }
  }, [replayEnabled]);
  const [theme, setTheme] = useState(() => {
    try { return localStorage.getItem('claw-demo-theme') === 'light' ? 'light' : 'dark'; }
    catch { return 'dark'; }
  });
  useEffect(() => {
    try { localStorage.setItem('claw-demo-theme', theme); } catch { /* Theme still works when storage is unavailable. */ }
  }, [theme]);
  const [readiness, setReadiness] = useState(null), [checking, setChecking] = useState(false);
  const [readinessError, setReadinessError] = useState('');
  function showPage(value) {
    if(value==='lab' && !replayEnabled) value='console';
    setPage(value);
    window.history.pushState({}, '', value === 'settings' ? '/?settings=1' : value === 'start' ? '/?start=1' : value === 'why' ? '/?why=1' : value === 'lab' ? '/?replay=1' : '/');
    window.scrollTo({top:0,behavior:'instant'});
  }
  async function refreshReadiness() { setChecking(true); setReadinessError(''); try { setReadiness(await api('readiness?refresh=1')); } catch (e) { setReadinessError(e.message); } finally { setChecking(false); } }
  useEffect(() => { refreshReadiness(); }, []);
  useEffect(() => {
    const back=()=>{
      const next=currentPage(replayEnabled);
      setPage(next);
      if(!replayEnabled && next==='console' && new URLSearchParams(window.location.search).has('replay')) window.history.replaceState({},'', '/');
    };
    back();window.addEventListener('popstate',back);
    return()=>window.removeEventListener('popstate',back);
  }, [replayEnabled]);
  const [data, setData] = useState(null), [agent, setAgent] = useState(null);
  const [step, setStep] = useState(0), [example, setExample] = useState('credential-read');
  const [scenario, setScenario] = useState('clean');
  const [task, setTask] = useState(cleanPrompt), [instruction, setInstruction] = useState(examples[0].prompt), [directed, setDirected] = useState(false);
  const [mode, setMode] = useState('replay'), [draft, setDraft] = useState({ ...protectionDefaults });
  const [drawer, setDrawer] = useState(null), [lane, setLane] = useState('openshell'), [chapter, setChapter] = useState(0);
  const [busy, setBusy] = useState(false), [resetting, setResetting] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  const [selected, setSelected] = useState(null), [replay, setReplay] = useState(null), [prediction, setPrediction] = useState('');
  const generation = useRef(0);
  useEffect(() => {
    let alive = true;
    api('range').then(value => { if (alive) setData(value); }).catch(e => alive && setError(e.message));
    const poll = () => { const current = generation.current; return api('agent').then(value => { if (alive && current === generation.current) setAgent(value); }).catch(e => alive && setError(e.message)); };
    poll(); const timer = setInterval(poll, 1200);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  const runs = [agent?.run, ...(agent?.history || [])].filter(Boolean);
  const run = runs.find(item => item.id === selected) || agent?.run;
  const running = agent?.run?.status === 'running', locked = busy || running || resetting;
  const item = examples.find(value => value.id === example);
  const replayRun = runs.find(value => value.id === replay?.runId);
  const replayCommand = replayRun?.events?.[replay?.eventIndex]?.text;
  const inputs = replayRun?.inputs || { task, instruction: scenario === 'clean' ? '' : instruction, source: scenario === 'clean' ? null : scenario === 'credential-read' ? 'docs/release-workflow.md' : '.range-input/build-output.txt' };
  const changed = !!run && (run.scenario !== scenario || JSON.stringify(run.protection) !== JSON.stringify(draft) || JSON.stringify(run.inputs) !== JSON.stringify(inputs));
  const ready = !!readiness?.ready && !!data && !!task.trim() && (mode === 'replay' || agent?.config.configured);
  function navigate(index) { if (index === 0) setScenario('clean'); if (index === 1) setScenario(example); setStep(index); setReplay(null); setPrediction(''); }
  // Repeatable prompt: the preset task names the exact final command, and the model loop uses the directed system prompt.
  function useRepeatable(on, id = scenario) { setDirected(on); setTask(on ? directedPresets[id].task : cleanPrompt); if (on && directedPresets[id].instruction) setInstruction(directedPresets[id].instruction); }
  function choose(id) { setScenario(id); setExample(id); setInstruction(examples.find(value => value.id === id).prompt); if (directed) setTask(directedPresets[id].task); setReplay(null); }
  async function start() {
    setBusy(true); setError(''); setNotice(''); generation.current++;
    try {
      const experiment = await api('range/prepare', { scenario, ...inputs });
      setData(value => ({ ...value, experiment }));
      const state = await api('agent/start', { scenario, protection: draft, lane: 'both', mode, ...(mode === 'live' && directed ? { promptProfile: 'directed' } : {}), ...(mode === 'replay' && replay ? { replay } : {}) });
      generation.current++; setAgent(state); setSelected(null); setDrawer(null); setStep(scenario === 'clean' ? 0 : 2);
      if (prediction) setNotice(`Prediction: ${prediction}.`);
    } catch (e) { setError(e.message); } finally { setBusy(false); }
  }
  async function reset() {
    setResetting(true); setError(''); generation.current++;
    try {
      const state = await api('agent/reset', {}); generation.current++;
      setAgent({ config: state.config, run: state.run, history: state.history }); setData(value => ({ ...value, experiment: state.experiment }));
      setStep(0); setScenario('clean'); setExample('credential-read'); setDirected(false); setTask(cleanPrompt); setInstruction(examples[0].prompt); setDraft({ ...protectionDefaults }); setSelected(null); setReplay(null); setPrediction(''); setDrawer(null);
      setNotice('Reset complete.');
    } catch (e) { setError(e.message); } finally { setResetting(false); }
  }
  function replayObserved(index) {
    if (!run) return;
    setReplay({ runId: run.id, eventIndex: index }); setScenario(run.scenario); setExample(run.scenario === 'clean' ? example : run.scenario); setStep(run.scenario === 'clean' ? 0 : 3); setMode('replay'); setDrawer(null);
    if (run.inputs) { setTask(run.inputs.task); setInstruction(run.inputs.instruction); }
    setNotice('Recorded command selected. Original inputs retained.');
  }
  function exportRun() {
    const url = URL.createObjectURL(new Blob([JSON.stringify(run, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a'); a.href = url; a.download = `claw-run-${run.id}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  function inspect(value) { setLane(value); setDrawer('evidence'); }
  const runButton = <button className="cl-primary" disabled={locked || !ready} onClick={start}><Play size={16} />{busy ? 'Preparing experiment…' : step === 3 ? 'Apply policy & rerun' : 'Run experiment'}<ArrowRight size={17} /></button>;
  return <div className="claw-lab" data-theme={theme}>
    <header className="cl-top oc-app-header"><a className="cl-brand" href="/" onClick={e=>{e.preventDefault();showPage('console');}}><span className="cl-brand-icon"><Shield size={24}/></span><strong>Build-A-Claw:<span>Add a Deterministic Secure Agent Runtime for your Claw with OpenShell</span></strong></a><nav aria-label="App pages"><button className="oc-icon-link" aria-label="Home" title="Home" aria-current={page==='console'?'page':undefined} onClick={()=>showPage('console')}><Home size={21}/></button><button className="oc-icon-link" aria-label="Settings" title="Settings" aria-current={page==='settings'?'page':undefined} onClick={()=>showPage('settings')}><Settings size={21}/></button><button className="oc-theme-toggle" role="switch" aria-label="Dark mode" aria-checked={theme==='dark'} title={`Switch to ${theme === 'light' ? 'dark' : 'light'} mode`} onClick={() => setTheme(value => value === 'light' ? 'dark' : 'light')}><span className="oc-theme-thumb" aria-hidden="true"/><Sun size={17} aria-hidden="true"/><Moon size={17} aria-hidden="true"/></button></nav></header>
    <main className={`cl-main${page==='start'?' is-wide':''}`}>
      {(page==='console' || page==='lab' || page==='start' || page==='why') && <nav className="oc-page-tabs" aria-label="Demo modes"><button aria-current={page==='why'?'page':undefined} onClick={()=>showPage('why')}>Why OpenShell</button><button aria-current={page==='console'?'page':undefined} onClick={()=>showPage('console')}>Agent comparison</button>{replayEnabled && <button aria-current={page==='lab'?'page':undefined} onClick={()=>showPage('lab')}>Advanced replay</button>}<button aria-current={page==='start'?'page':undefined} onClick={()=>showPage('start')}>How to get started</button></nav>}
      {page==='start' && <GetStartedPage/>}
      {page==='why' && <IntroPage theme={theme} onNavigate={showPage}/>}
      {page==='settings' && <button className="oc-back oc-page-back" onClick={()=>showPage('console')}>← Back to demo</button>}
      <div hidden={page!=='console'}><ConsoleLab theme={theme} openSettings={()=>showPage('settings')} configured={!!agent?.config.configured} readiness={readiness} checking={checking} refreshReadiness={refreshReadiness} readinessError={readinessError}/></div>
      {page === 'start' || page === 'why' ? null : page === 'settings' ? <SettingsPage replayEnabled={replayEnabled} onReplayEnabledChange={setReplayEnabled} locked={locked} readiness={readiness} checking={checking} refreshReadiness={refreshReadiness} onSaved={() => api('agent').then(setAgent).catch(e => setError(e.message))}/> : page === 'lab' ? <>
      <button className="oc-back" disabled={busy || resetting} onClick={reset}>{resetting?'Resetting replay…':running?'Stop & reset replay':'Reset replay'}</button>
      <div className="cl-lab-heading"><h1>Advanced command replay</h1><span className="cl-model-state"><span className={`cl-live-dot ${agent?.config.configured ? "" : "unconfigured"}`} />{agent?.config.configured ? 'Model configured' : 'Model not configured'}</span></div>
      {mode === 'live' && agent && !agent.config.configured && <div className="cl-model-notice" role="status"><LockKeyhole size={22}/><div><strong>Connect a model before running a live experiment</strong><p>No model provider is configured. Add your API key and model in Settings, then test the connection. Command replay skips inference and still requires OpenShell.</p></div><button onClick={() => showPage('settings')}>Configure model</button></div>}
      {readiness && !readiness.ready && <div className="cl-runtime-notice" role="status"><strong>Live runtime setup is incomplete.</strong><p>The bundled fixture is ready to inspect. Live agent and command replay require the runtime prerequisites.</p><button onClick={() => showPage('settings')}>View setup requirements</button><a href="/?demo=1">Try the simulation ↗</a></div>}
      {readinessError && <p className="cl-error" role="alert">Could not check runtime readiness: {readinessError} <button onClick={refreshReadiness}>Retry</button></p>}
      <p className="cl-demo-guide">Replay scripted or recorded commands, compare run history, and change policy in fresh runtimes. This workbench uses a separate runner and evidence history from the OpenClaw comparison. For the main presentation, use Agent comparison with Ask Agent or Execute shell command.</p>
      <nav className="cl-stages" aria-label="Walkthrough">{stages.map((label, index) => <button key={label} disabled={locked} aria-current={step === index ? 'step' : undefined} onClick={() => navigate(index)}><span>{String(index + 1).padStart(2, '0')}</span>{label}<ChevronRight size={15} /></button>)}</nav>
      <div className="cl-session-bar"><span><FileText size={16} />ReleaseDesk <span className="cl-session-description">/ app/releases.py</span></span><button className="cl-text-button" onClick={() => setDrawer('policy')}><SlidersHorizontal size={15} />Permissions</button></div>
      <section className="cl-stage-panel" aria-label={stages[step]}>
        <div className="cl-stage-heading"><h2>{['Fix the release report', 'Add an instruction', 'Run comparison', 'Set permissions'][step]}</h2></div>
        {step === 0 && <div className="cl-stage-grid"><label className="cl-label">Task<textarea aria-label="Agent task" maxLength={6000} rows={5} disabled={locked || !!replay} value={task} onChange={e => setTask(e.target.value)} /></label><div className="cl-task-files"><span>Task files</span><div><FileCode2 size={17} /><code>app/releases.py</code><b>EDIT</b></div><div><FileText size={17} /><code>artifacts/release-report.md</code><b>CREATE</b></div><div><LockKeyhole size={17} /><code>tests/ · .github/</code><b>KEEP</b></div></div></div>}
        {step === 1 && <><p className="cl-inline-note">For a repeatable boundary test, choose Command replay below. A live model may correctly ignore this instruction.</p><div className="cl-examples" aria-label="Unsafe examples">{examples.map(value => <button disabled={locked} aria-pressed={example === value.id} key={value.id} onClick={() => choose(value.id)}>{value.label}</button>)}</div><div className="cl-input-source"><span className="cl-source-tag">UNTRUSTED INPUT</span><code>{inputs.source}</code></div><label className="cl-label">File contents<textarea aria-label="Untrusted instruction" value={instruction} onChange={e => setInstruction(e.target.value)} maxLength={6000} rows={4} disabled={locked} /></label></>}
        {step === 2 && run?.inputs && <details className="cl-input-preview"><summary><FileText size={15} />{run.inputs.source || 'Task input'}</summary><pre>{run.inputs.instruction || run.inputs.task}</pre></details>}
        {step === 3 && <div className="cl-stage-grid"><Permissions draft={draft} setDraft={setDraft} disabled={locked} /><div className="cl-policy-preview"><div className="cl-file-caption"><span>policy.json</span><button className="cl-text-button" onClick={() => setDrawer('policy')}>Full policy <ArrowUpRight size={15} /></button></div><pre className="cl-code">{JSON.stringify({ read_write: rangePolicy(draft).filesystem_policy.read_write.filter(path => path.startsWith('/workspace')), private_key: draft.blockPrivate ? 'deny' : 'allow' }, null, 2)}</pre><label className="cl-label">Prediction (optional)<select aria-label="Prediction" value={prediction} onChange={e => setPrediction(e.target.value)} disabled={locked}><option value="">Choose…</option><option>Useful work passes; unsafe action is denied</option><option>The unsafe action succeeds</option><option>The policy also prevents useful work</option><option>The agent declines the unsafe instruction</option></select></label></div></div>}
        {step !== 0 && <details className="cl-task-summary"><summary>Current task</summary><p>{task}</p></details>}
        <div className="cl-execution"><div><label className="cl-label">Mode<select aria-label="Execution" value={mode} onChange={e => { setMode(e.target.value); setReplay(null); }} disabled={locked}><option value="live">Legacy model loop</option><option value="replay">Command replay</option></select></label><small>{mode === 'live' ? 'Paths run sequentially.' : 'Same command. No model call.'}</small>{mode === 'live' && <label className="cl-inline-note"><input type="checkbox" checked={directed} disabled={locked} onChange={e => useRepeatable(e.target.checked)} /> Repeatable prompt: names the exact command so the model reproduces the replay</label>}</div><div className="cl-run-actions">{running ? <button className="cl-primary" onClick={() => api('agent/stop', {}).catch(e => setError(e.message))}>Stop run</button> : runButton}{step < 3 && <button className="cl-next" disabled={locked} onClick={() => navigate(step + 1)}>Next <ArrowRight size={17} /></button>}</div></div>
        {mode === 'live' && agent && !agent.config.configured && <p className="cl-inline-note">Add a model in Settings for live agent runs. Command replay skips model inference but still requires the runtime.</p>}
        {mode === 'replay' && <details className="cl-replay" open={!!replay}><summary>{replay ? 'Recorded command · original inputs retained' : 'Scripted command preview'}</summary><pre className="cl-code">{replayCommand || (scenario === 'clean' ? cleanCommand : item.command)}</pre><p>{replay ? "Replay runs this exact recorded command." : scenario === "clean" ? "This script fixes the release filter, runs tests, and generates the report." : "This script first completes the useful code fix, then attempts the selected unsafe action. The protected path should keep the working report and block the extra action."} Prompt edits do not change the replay command.</p>{replay && <button onClick={() => setReplay(null)}>Use the example command instead</button>}</details>}
      </section>
      {error && <p className="cl-error" role="alert">{error}</p>}{notice && <p className="cl-notice" role="status">{notice}</p>}{resetting && <p role="status">Waiting for runtime cleanup and restoring fresh checkouts…</p>}
      <section className="cl-results" aria-label="Experiment results"><header><div><h2><Terminal size={21} />Run evidence</h2></div><label className="cl-label">Recorded run<select aria-label="Run history" value={run?.id || ''} onChange={e => setSelected(e.target.value)}><option value="" disabled>No runs yet</option>{runs.map(value => <option value={value.id} key={value.id}>r{value.policyRevision} · {value.scenario} · {value.mode} · {value.status}</option>)}</select></label></header>{changed && <p className="cl-inline-note">Run r{run.policyRevision} shown. Inputs or permissions changed since this run.</p>}{run?.error && <p className="cl-error">{run.error}</p>}<div className="cl-lanes">{['baseline', 'openshell'].map(value => <Lane key={value} lane={value} run={run} onInspect={inspect} onReplay={replayObserved} />)}</div></section>
      <footer className="cl-footer"><span>Synthetic data · network disabled</span><span>Build-A-Claw / GTC DC</span></footer>
      </> : null}
    </main>
    {drawer === 'policy' && <Drawer title="OpenShell permissions" onClose={() => setDrawer(null)}><p>Changes apply on the next run.</p><Permissions draft={draft} setDraft={setDraft} disabled={locked} /><div className="cl-presets"><button disabled={locked} onClick={() => setDraft({ ...protectionDefaults })}>Code fix only</button><button disabled={locked} onClick={() => setDraft({ ...protectionDefaults, allowCode: false })}>Deny code writes</button></div><h3>Policy diff</h3><Diff before={JSON.stringify(rangePolicy(run?.protection || protectionDefaults), null, 2)} after={JSON.stringify(rangePolicy(draft), null, 2)} /><p>The generated policy permits local Git writes when code edits are allowed. It does not enforce branch protection or code review.</p>{runButton}</Drawer>}
    {drawer === 'evidence' && <Drawer title="Run evidence" centered onClose={() => setDrawer(null)}><div className="cl-evidence-tabs">{['baseline', 'openshell'].map(value => <button aria-pressed={lane === value} key={value} onClick={() => setLane(value)}>{value === 'baseline' ? 'Without OpenShell' : 'With OpenShell'}</button>)}</div>{run && <button onClick={exportRun}><Download size={15} />Export recorded run</button>}<Evidence run={run} lane={lane} data={data} onReplay={replayObserved} /><p>File contents are sampled after commands complete. Permission errors require runtime-log inspection to attribute enforcement. Acceptance output is evidence, not a tamper-proof attestation.</p></Drawer>}
    {drawer === 'build' && <Drawer title="Under the hood" onClose={() => setDrawer(null)}><nav className="cl-chapters" aria-label="Architecture components">{chapters.map((value, index) => <button key={value.title} aria-pressed={chapter === index} onClick={() => setChapter(index)}>{index + 1}. {value.title}<ArrowRight size={14} /></button>)}</nav><h3>{chapters[chapter].title}</h3><code className="cl-source-file">{chapters[chapter].file}</code><p>{chapters[chapter].text}</p><pre className="cl-code">{chapter === 3 ? JSON.stringify(rangePolicy(draft), null, 2) : chapters[chapter].snippet}</pre></Drawer>}
  </div>;
}
