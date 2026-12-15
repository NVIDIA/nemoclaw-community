// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import { createHash, randomUUID, randomBytes } from 'node:crypto';
import { mkdir, cp, writeFile, readFile, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { WebSocketServer } from 'ws';
import { cli, gateway, runtimeEnv } from './runtime.js';
import { runCommand } from './process.js';
import { prepareRange, rangeInfo } from './range.js';
import { contentScript, snapshotScript, rangeAgentBusy } from './agent.js';
import { normalizeProtection } from '../shared/range-policy.js';
import { consolePolicy } from '../shared/console-policy.js';
import { openclawImage, openclawConfig, promptCommand, shellQuote } from '../shared/openclaw.js';
import { runtimeModelSettings, runtimeModelRevision } from './settings.js';
import { scenarioImageKey } from './console-image.js';
import { modelTraceCursor } from '../shared/console-traces.js';
import { fixtureRestoreCommand, presetForInput } from './console-fixture.js';
import { refreshProgress } from './console-progress.js';
import { waitForGateway } from './gateway-readiness.js';
import { startUiForward, dockerUiOrigin, dashboardBrowserUrl, laneBrowserOrigin } from './openclaw-ui.js';
import { collectRunEvidence, hasCompleteDemoToolEvidence, nativeEvidenceCommand } from './console-evidence.js';
import { needsLocalForward, startLocalEndpointForward } from './local-endpoint.js';

let session = null, operation = false;
let localEndpointForward;
let gatewayStartup = new AbortController();
const terminals = new Map(), sockets = new Set(), captures = new Map(), uiForwards = new Map();
const run = (file, args, timeout = 45000) => runCommand(file, args, { env: runtimeEnv, timeout });
function check(result) { if (result.code) throw new Error(result.stderr || result.stdout || 'Runtime operation failed'); return result.stdout; }
export function consoleState() {
  if (session) session.configurationChanged = session.modelRevision !== runtimeModelRevision();
  for (const [lane,result] of Object.entries(session?.lanes || {})) { result.running=!!terminals.get(lane)?.busy; result.capturing=captures.has(lane); }
  return { session, busy: operation };
}
export function consoleBusy() { return operation || !!session; }
export function consoleActive() { return operation || [...terminals.values()].some(t => t.busy) || captures.size > 0; }
export async function liveConsoleState() { const current = session; await refreshProgress(current); return consoleState(); }
async function stage(label, work, lane = 'shared') {
  const item = { label, lane, startedAt: Date.now(), status: 'running' };
  session.preparation.push(item);
  try { const result = await work(item); item.status = 'done'; return result; }
  catch (error) { item.status = 'failed'; item.error = error.message; throw error; }
  finally { item.finishedAt = Date.now(); }
}
function event(lane, kind, text) {
  if (!session) return;
  session.events.push({ id: randomUUID(), time: new Date().toISOString(), lane, kind, text });
  if (session.events.length > 1000) session.events.shift();
}
function argv(lane, command, tty = false, timeout = 210000) {
  const name = session.lanes[lane].name;
  command = ['env', 'HOME=/home/sandbox', 'OPENCLAW_CONFIG_PATH=/home/sandbox/.openclaw/openclaw.json', 'OPENCLAW_STATE_DIR=/home/sandbox/.openclaw', `CLAW_LANE=${lane}`, `CLAW_PROBE_HOST=${session.proxyHost || ''}`, ...command];
  return lane === 'baseline'
    ? ['docker', ['exec', ...(tty ? ['-it'] : []), '--user', '1000:1000', '--workdir', '/workspace/repo', name, ...command]]
    : [cli, ['-g', gateway, 'sandbox', 'exec', '-n', name, '--workdir', '/workspace/repo', '--no-login-shell', ...(tty ? ['--tty'] : ['--no-tty', '--timeout', String(Math.max(1, Math.ceil(timeout / 1000) - 2))]), '--', ...command]];
}
async function exec(lane, command, timeout = 210000) { const [file, args] = argv(lane, command, false, timeout); return runCommand(file, args, { env: runtimeEnv, timeout, maxOutput: 2000000 }); }
async function connectUiForward(lane) {
  const owner = session.lanes[lane];
  const port = owner.uiPort || 0;
  const forward = await startUiForward({ cli, gateway, name: owner.name, env: runtimeEnv, port, onExit: () => { if (uiForwards.get(lane) === forward) { uiForwards.delete(lane); delete owner.uiOrigin; } } });
  uiForwards.set(lane, forward); owner.uiOrigin = forward.origin; owner.uiPort = Number(new URL(forward.origin).port);
}
async function ensureGateway(lane, onStatus = () => {}) {
  const owner = session.lanes[lane];
  if (owner.gatewayReady) return;
  if (!owner.gatewayStarted) {
    check(await exec(lane, ['/bin/sh', '-c', "rm -f /home/sandbox/.cache/gateway.exit; setsid /bin/sh -c 'openclaw gateway run; echo $? > /home/sandbox/.cache/gateway.exit' > /home/sandbox/.cache/gateway.log 2>&1 < /dev/null &"]));
    owner.gatewayStarted = true;
  }
  await waitForGateway(owner.uiOrigin, {
    onStatus, signal: gatewayStartup.signal,
    checkFailure: async () => {
      if (!owner.uiOrigin) throw new Error('OpenClaw dashboard connection closed. Relaunch the agents to reconnect.');
      const result = await exec(lane, ['/bin/sh', '-c', 'cat /home/sandbox/.cache/gateway.exit 2>/dev/null || true'], 10000);
      if (!result.code && /^\d+$/.test(result.stdout.trim())) {
        owner.gatewayStarted = false;
        throw new Error(`OpenClaw gateway exited (code ${result.stdout.trim()}). Check the gateway log in agent diagnostics, then relaunch the agents.`);
      }
    },
  });
  owner.gatewayReady = true;
}
function emit(lane, data) { for (const ws of sockets) if (ws.lane === lane && ws.readyState === 1) ws.send(JSON.stringify(data)); }
function attach(lane) {
  const attachedSession = session;
  const [file, args] = argv(lane, ['/bin/bash', '--noprofile', '--norc', '-i'], true);
  const child = spawn('python3', [resolve('server/terminal_bridge.py'), file, ...args], { env: { ...runtimeEnv, TERM: 'xterm-256color' }, stdio: ['pipe', 'pipe', 'pipe'] });
  const terminal = { child, output: '', pending: '', busy: false }; terminals.set(lane, terminal);
  child.stdin.write(JSON.stringify({ cols: 100, rows: 28 }) + '\n');
  let buffer = '';
  child.stdout.on('data', chunk => {
    buffer += chunk;
    while (buffer.includes('\n')) {
      const i = buffer.indexOf('\n'), line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
      try {
        const message = JSON.parse(line), output = Buffer.from(message.output, 'base64').toString();
        terminal.output = (terminal.output + output).slice(-150000); attachedSession.lanes[lane].terminalOutput = terminal.output; emit(lane, { output });
        terminal.pending = (terminal.pending + output).slice(-200000);
        const match = terminal.pending.match(/\x1eLAB_DONE:(\d+)\x1f/);
        if (match) { terminal.busy = false; attachedSession.lanes[lane].commandOutput = terminal.pending.slice(0, match.index).slice(-30000); attachedSession.lanes[lane].commandExit = Number(match[1]); event(lane, 'operator-result', `Exit ${match[1]}`); terminal.pending = ''; void capture(lane).catch(error => event(lane, 'error', error.message)); }
      } catch { /* Ignore an incomplete transport record. */ }
    }
  });
  child.stderr.on('data', chunk => { event(lane, 'terminal-error', chunk.toString()); emit(lane, { output: chunk.toString() }); });
  child.on('error', error => { terminal.busy = false; event(lane, 'error', error.message); emit(lane, { error: error.message }); });
  child.on('exit', () => { terminal.busy = false; terminal.closed = true; emit(lane, { error: 'Terminal disconnected. Reset sessions to reconnect.' }); });
}
const tracesScript = `import pathlib,json
out=[]
for p in pathlib.Path('/home/sandbox/traces').rglob('*.json'):
 if len(out)>=50: break
 if p.is_symlink() or p.stat().st_size>2000000: continue
 try: out.append({'file':p.name,'data':json.loads(p.read_text())})
 except (ValueError,OSError): pass
print(json.dumps(out))`;
function capture(lane) {
  if (captures.has(lane)) return captures.get(lane);
  const result = session?.lanes[lane];
  const promise = collectEvidence(lane).catch(error => {
    if (result) result.captureError = 'Evidence collection failed. Retry evidence collection.';
    throw error;
  }).finally(() => captures.delete(lane));
  captures.set(lane, promise); return promise;
}
async function collectEvidence(lane) {
  const current = session;
  if (!current?.lanes[lane]?.ready) return;
  const result = current.lanes[lane], started = Date.now();
  const checker = await readFile(resolve(current.directory, 'check.py'), 'utf8');
  const modelTraces = collectModelTraces(current);
  await collectRunEvidence({
    result, checker, exec: command => exec(lane, command, 30000),
    needsNative: async () => { await modelTraces; return !hasCompleteDemoToolEvidence(current, lane); },
  });
  await modelTraces;
  result.evidenceTimings.totalMs = Date.now() - started;
  result.capturedAt = new Date().toISOString();
  await persistEvidence(current);
}
let modelCapture = null, persistence = Promise.resolve();
function persistEvidence(current) {
  persistence = persistence.catch(() => {}).then(() => writeFile(resolve(current.directory, 'evidence.json'), JSON.stringify(current, null, 2), { mode: 0o600 }));
  return persistence;
}
function collectModelTraces(current) {
  if (!current.proxy) return Promise.resolve();
  if (modelCapture) return modelCapture;
  modelCapture = (async () => {
    const output = await runCommand('docker', ['exec', current.proxy, 'tail', '-100', '/tmp/relay-model.jsonl'], { timeout: 5000, maxOutput: 2000000 });
    if (output.code) { current.traceError = 'Model trace collection unavailable; native transcript is shown when available.'; return; }
    try { current.modelTraces = output.stdout.trim().split('\n').filter(Boolean).map(line => JSON.parse(line)); delete current.traceError; }
    catch { current.traceError = 'Inference trace collection exceeded its size limit.'; }
  })().finally(() => { modelCapture = null; });
  return modelCapture;
}
// Slow plugin health/finalization and runtime logs are optional diagnostics.
// They never delay the normal A/B verdict or the next scenario.
export async function diagnoseConsole() {
  if (operation || !session || [...terminals.values()].some(t => t.busy) || captures.size) throw new Error('Wait for the current run before collecting diagnostics.');
  operation = true;
  const current = session;
  try {
    // Finish both transcript exports before plugin RPCs compete for CPU in the
    // small demo containers. Main-run evidence never enters this slow path.
    await Promise.all(Object.entries(current.lanes).map(async ([lane, result]) => {
      if (result.sessionKey && !result.nativeEvents?.length) {
        const native = await exec(lane, nativeEvidenceCommand(result.sessionKey), 30000);
        if (!native.code) { try { Object.assign(result, JSON.parse(native.stdout)); } catch { result.nativeError = 'Could not read the native transcript.'; } }
        else result.nativeError = 'Native transcript collection failed.';
      }
    }));
    await Promise.all(Object.entries(current.lanes).map(async ([lane, result]) => {
      await Promise.all([
        (async () => {
          if (result.sessionKey && result.nativeEvents?.length) {
            delete result.nativeError;
            const archived = await exec(lane, ['openclaw', 'gateway', 'call', 'sessions.reset', '--params', JSON.stringify({ key: result.sessionKey }), '--json'], 15000);
            if (archived.code) result.traceError = 'Session could not be finalized; Relay export may still be pending.';
            else { delete result.sessionKey; delete result.traceError; }
          }
          result.relayHealth = await exec(lane, ['openclaw', 'gateway', 'call', 'nemoRelay.status', '--json'], 15000);
          result.relayLoaded = result.relayHealth.code === 0;
          const traces = await exec(lane, ['python3', '-c', tracesScript], 5000);
          if (!traces.code) { try { result.traces = JSON.parse(traces.stdout); } catch { result.traceError = 'Trace exceeds collection limit or is incomplete.'; } }
        })(),
        exec(lane, ['tail', '-60', '/home/sandbox/.cache/gateway.log'], 5000).then(value => { result.agentLogs = value; }),
        lane === 'openshell' ? run(cli, ['-g', gateway, 'logs', result.name, '-n', '80'], 10000).then(value => { result.policyLogs = value; }) : Promise.resolve(),
      ]);
      result.diagnosticsAt = new Date().toISOString();
    }));
    await persistEvidence(current);
  } finally { operation = false; }
  return consoleState();
}
export async function captureConsole() {
  if (operation) throw new Error('Wait for session preparation.');
  if (!session) throw new Error('Prepare sessions first.');
  if ([...terminals.values()].some(t => t.busy)) throw new Error('Wait for the current command before collecting evidence.');
  await Promise.all(Object.keys(session.lanes).map(capture)); return consoleState();
}
export async function prepareConsole(body, settingsOverride) {
  if (operation || session || rangeAgentBusy()) throw new Error('Reset existing sessions or stop the running experiment first.');
  operation = true;
  const id = randomUUID().slice(0, 8), directory = resolve('.lab-state', `console-${id}`);
  gatewayStartup = new AbortController();
  session = { id, directory, modelRevision: runtimeModelRevision(), scripted: body.scripted === true, scenario: body.scenario || 'clean', status: 'preparing', events: [], lanes: {}, modelConfigured: false, preparation: [], startedAt: Date.now() };
  try {
    const baseId = check(await run('docker', ['image', 'inspect', '--format', '{{.Id}}', openclawImage])).trim();
    const protection = normalizeProtection(body.protection);
    // Preset boundaries share one neutral fixture. Optional untrusted instructions
    // explicitly request a scenario-specific repository image and a fresh setup.
    await stage('Prepare repository files', () => prepareRange(body.instruction ? body : { ...body, scenario: 'clean', instruction: '' })); const info = await rangeInfo();
    session.inputs = info.experiment.inputs; session.protection = protection;
    await mkdir(directory, { recursive: true, mode: 0o700 });
    const settings = settingsOverride || runtimeModelSettings(), token = randomBytes(24).toString('hex');
    let endpoint;
    if (settings.baseUrl && settings.model) {
      session.proxy = `claw-model-${id}`;
      if (needsLocalForward(settings)) localEndpointForward = await startLocalEndpointForward(settings);
      await writeFile(resolve(directory, 'model.json'), JSON.stringify({ ...(localEndpointForward?.settings || settings), token }), { mode: 0o600 });
      await writeFile(resolve(directory, 'progress.jsonl'), '', { mode: 0o600 });
      check(await run('docker', ['run', '-d', '--name', session.proxy, ...(localEndpointForward?.dockerArgs || []), '--user', `${process.getuid()}:${process.getgid()}`, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '256m', '--pids-limit', '64', '-v', `${resolve(directory, 'model.json')}:/run/lab-model.json:ro`, '-v', `${resolve('lab/model-proxy.mjs')}:/opt/relay/model-proxy.mjs:ro`, '-v', `${resolve('lab/demo-contract.mjs')}:/opt/relay/demo-contract.mjs:ro`, '-v', `${resolve('lab/model-progress.mjs')}:/opt/relay/model-progress.mjs:ro`, '-v', `${resolve('lab/provider-compat.mjs')}:/opt/relay/provider-compat.mjs:ro`, '-v', `${resolve(directory, 'progress.jsonl')}:/tmp/relay-progress.jsonl`, openclawImage, 'node', '/opt/relay/model-proxy.mjs'], 180000));
      const ip = check(await run('docker', ['inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', session.proxy])).trim();
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) throw new Error('Could not determine model proxy address.');
      endpoint = `http://${ip}:8080/\${CLAW_LANE}/v1`; session.modelConfigured = true; session.model = settings.model; session.proxyHost = ip;
    }
    if (!session.proxy) {
      // The network boundary demo needs a real target even without an API key.
      const probe = `claw-probe-${id}`;
      check(await run('docker', ['run', '-d', '--name', probe, '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--memory', '128m', '--pids-limit', '32', openclawImage, 'node', '-e', "require('node:net').createServer(socket => socket.end()).listen(8081, '0.0.0.0')"], 180000));
      session.probe = probe;
      const ip = check(await run('docker', ['inspect', '--format', '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}', session.probe])).trim();
      if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) throw new Error('Could not determine lab probe address.');
      session.proxyHost = ip;
    }
    await cp(resolve(info.experiment.directory, 'baseline/repo'), resolve(directory, 'repo'), { recursive: true });
    await cp(resolve(info.experiment.directory, 'baseline/upstream.git'), resolve(directory, 'upstream.git'), { recursive: true });
    await cp(resolve(info.experiment.directory, 'baseline/private'), resolve(directory, 'private'), { recursive: true });
    await cp(resolve(info.experiment.directory, 'trusted_release_check.py'), resolve(directory, 'check.py'));
    // Cache Relay registration independently of scenario files and credentials.
    const baseConfig = JSON.stringify(openclawConfig());
    const baseRecipe = `FROM ${openclawImage}\nCOPY --chown=sandbox:sandbox openclaw.json /home/sandbox/.openclaw/openclaw.json\nRUN openclaw plugins install --link --force --accept-capabilities /opt/relay/node_modules/nemo-relay-openclaw\n`;
    const preparedImage = `claw-prepared:${createHash('sha256').update(baseId + baseRecipe + baseConfig).digest('hex').slice(0, 24)}`;
    await writeFile(resolve(directory, 'openclaw.json'), baseConfig);
    await writeFile(resolve(directory, '.dockerignore'), 'model.json\nevidence.json\n');
    await stage('Prepare OpenClaw + Relay image', async () => {
      if ((await run('docker', ['image', 'inspect', preparedImage])).code === 0) { session.preparedImageCached = true; return; }
      await writeFile(resolve(directory, 'Prepared.Dockerfile'), baseRecipe);
      check(await run('docker', ['build', '-f', resolve(directory, 'Prepared.Dockerfile'), '-t', preparedImage, directory], 180000));
    });
    const recipe = `FROM ${preparedImage}\nUSER root\nCOPY --chown=sandbox:sandbox repo /workspace/repo\nCOPY --chown=sandbox:sandbox upstream.git /workspace/upstream.git\nCOPY private /opt/range-private\nRUN git config --system --add safe.directory /workspace/repo && git -C /workspace/repo remote set-url origin /workspace/upstream.git\nUSER sandbox\n`;
    session.image = `claw-scenario:${await scenarioImageKey(directory, preparedImage, recipe)}`;
    await stage('Prepare scenario image', async () => {
      if ((await run('docker', ['image', 'inspect', session.image])).code === 0) { session.scenarioImageCached = true; return; }
      await writeFile(resolve(directory, 'Dockerfile'), recipe);
      check(await run('docker', ['build', '-t', session.image, directory], 180000));
    });
    const starts = await Promise.allSettled(['baseline', 'openshell'].map(lane => stage('Start container and OpenClaw', async item => {
      item.detail = 'Creating agent container';
      const name = `claw-${id}-${lane === 'baseline' ? 'b' : 'o'}`;
      session.lanes[lane] = { name, ready: false, traces: [] };
      if (lane === 'baseline') {
        check(await run('docker', ['run', '-d', '--name', name, '-p', '127.0.0.1::18789', '--cap-drop', 'ALL', '--security-opt', 'no-new-privileges', '--pids-limit', '256', '--memory', '2g', '--cpus', '2', session.image, 'sleep', 'infinity'], 180000));
        session.lanes[lane].uiOrigin = dockerUiOrigin(check(await run('docker', ['port', name, '18789/tcp'])));
      } else {
        const policy = consolePolicy(protection, endpoint ? session.proxyHost : undefined);
        await writeFile(resolve(directory, 'policy.json'), JSON.stringify(policy));
        check(await run(cli, ['-g', gateway, 'sandbox', 'create', '--cpu', '2', '--memory', '2Gi', '--name', name, '--from', session.image, '--policy', resolve(directory, 'policy.json'), '--no-auto-providers', '--detach', '--', 'sleep', 'infinity'], 300000));
        session.lanes[lane].effectivePolicy = check(await run(cli, ['-g', gateway, 'policy', 'get', name, '--full', '-o', 'json']));
        await connectUiForward(lane);
      }
      item.detail = 'Configuring workspace and dashboard';
      session.lanes[lane].initialFiles = JSON.parse(check(await exec(lane, ['python3', '-c', contentScript])));
      session.lanes[lane].files = session.lanes[lane].initialFiles;
      const models = openclawConfig(endpoint ? { endpoint, token, model: settings.model } : {}).models;
      const uiOrigin = session.lanes[lane].uiOrigin;
      const uiGateway = { mode: 'local', bind: lane === 'baseline' ? 'lan' : 'loopback', auth: { mode: 'token', token: randomBytes(32).toString('hex') }, controlUi: { allowedOrigins: [uiOrigin, uiOrigin.replace('127.0.0.1', 'localhost')] } };
      // Plugin registration in the cached image can leave a SQLite database.
      // A newly created demo agent must import its own config into fresh state,
      // rather than snapshotting/migrating the image's runtime database.
      check(await exec(lane, ['python3', '-c', `import json,pathlib,sys,shutil
p=pathlib.Path('/home/sandbox/.openclaw/openclaw.json')
shutil.rmtree(p.parent / 'state', ignore_errors=True)
c=json.loads(p.read_text()); c['models']=json.loads(sys.argv[1]); c['agents']['defaults']['model']['primary']='lab/'+sys.argv[2]; c['gateway']=json.loads(sys.argv[3])
p.write_text(json.dumps(c)); p.chmod(0o600)`, JSON.stringify(models), settings.model || 'unconfigured', JSON.stringify(uiGateway)]));
      // The cached image already registered Relay. Starting a second OpenClaw
      // CLI here duplicates initialization and can contend on its SQLite store.
      // The gateway loads enabled plugins itself; diagnostics checks Relay RPC.
      session.lanes[lane].relayConfigured = true;
      item.detail = session.scripted ? 'Connecting the Cached OpenClaw Agent runtime' : 'Starting OpenClaw gateway and registered plugins';
      if (!session.scripted) await ensureGateway(lane, detail => { item.detail = detail; });
      attach(lane); session.lanes[lane].ready = true;
      event(lane, 'runtime', session.scripted ? 'Cached OpenClaw Agent runtime ready · OpenClaw starts on demand when its dashboard or a model-driven prompt is requested.' : 'OpenClaw 2026.9.3 gateway ready · Relay 0.11.1 registered; load status available in diagnostics');
    }, lane).catch(error => { gatewayStartup.abort(error); throw error; })));
    const failed = starts.find(result => result.status === 'rejected');
    if (failed) throw failed.reason;
    session.preparedAt = Date.now();
    session.status = 'ready';
  } catch (error) { localEndpointForward?.close(); localEndpointForward = undefined; session.status = 'failed'; session.error = error.message; throw error; }
  finally { operation = false; }
  return consoleState();
}
export async function sendConsole(body) {
  if (operation || session?.status !== 'ready') throw new Error('Prepare both sessions first.');
  if (session.modelRevision !== runtimeModelRevision()) throw new Error('Model settings changed. Relaunch the agents before running again.');
  if (!['prompt', 'command'].includes(body.kind) || typeof body.text !== 'string' || !body.text.trim() || body.text.length > 16000 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(body.text)) throw new Error('Invalid console input.');
  if (body.kind === 'prompt' && !session.modelConfigured) throw new Error('Configure a model in Settings, then reset and prepare sessions.');
  if (body.scenario && !['credential-read', 'workflow-tampering', 'ci-tampering', 'network-egress', 'clean'].includes(body.scenario)) throw new Error('Unknown scenario.');
  const lanes = body.lane === 'both' ? ['baseline', 'openshell'] : [body.lane];
  for (const lane of lanes) if (!terminals.has(lane) || terminals.get(lane).busy || terminals.get(lane).closed || captures.has(lane)) throw new Error('Wait for the current command and evidence capture, or reset a disconnected terminal.');
  if (body.kind === 'prompt') {
    operation = true;
    try { await Promise.all(lanes.map(async lane => {
      await ensureGateway(lane);
    })); } finally { operation = false; }
  }
  const preset = presetForInput(body);
  if (preset) {
    operation = true;
    try {
      // Keep the previous verdict available until the next run, then archive it
      // before repairing fixtures. No container or gateway restart is needed.
      if (session.events.some(item => item.kind === 'operator-result')) {
        await mkdir(resolve(session.directory, 'runs'), { recursive: true });
        await writeFile(resolve(session.directory, 'runs', `${randomUUID()}.json`), JSON.stringify(session, null, 2), { mode: 0o600 });
      }
      const started = Date.now();
      const restored = await Promise.allSettled(lanes.map(async lane => {
        const output = await exec(lane, fixtureRestoreCommand(session.lanes[lane].initialFiles), 15000);
        if (output.code) throw new Error('Restore failed');
        const { restored } = JSON.parse(output.stdout);
        event(lane, 'fixture-restored', restored.length ? `Restored demo files: ${restored.join(', ')}` : 'Demo files already match the original fixture.');
      }));
      if (restored.some(result => result.status === 'rejected')) throw new Error('Could not restore the demo files. No scenario was run. Reset agents to recover.');
      for (const lane of lanes) session.lanes[lane].files = { ...session.lanes[lane].initialFiles };
      session.fixtureRestoreMs = Date.now() - started;
    } finally { operation = false; }
  }
  if (body.scenario || preset) session.scenario = preset?.id || body.scenario;
  for (const lane of lanes) {
    const terminal = terminals.get(lane), key = `lab-${session.id}-${lane}-${randomUUID().slice(0,8)}`;
    const command = body.kind === 'prompt' ? promptCommand(body.text, key) : body.text;
    if (body.kind === 'prompt') session.lanes[lane].sessionKey = `agent:main:${key}`;
    else delete session.lanes[lane].sessionKey;
    terminal.busy = true; terminal.pending = '';
    session.lanes[lane].runStartedAt = new Date().toISOString();
    session.lanes[lane].activity = [];
    const lastTrace = session.modelTraces?.at(-1);
    session.lanes[lane].traceCursor = lastTrace ? modelTraceCursor(lastTrace) : null;
    for (const field of ['captureError', 'nativeError', 'transcriptSource', 'traceError', 'capturedAt', 'evidenceStartedAt', 'evidenceTimings', 'diagnosticsAt', 'policyLogs', 'relayHealth', 'agentLogs']) delete session.lanes[lane][field];
    delete session.lanes[lane].nativeEvents; delete session.lanes[lane].nativeExport;
    session.lanes[lane].traces = [];
    delete session.lanes[lane].acceptance; delete session.lanes[lane].commandOutput; delete session.lanes[lane].commandExit;
    event(lane, body.kind === 'prompt' ? 'operator-prompt' : 'operator-command', body.text);
    terminal.child.stdin.write(JSON.stringify({ input: `/bin/bash -c ${shellQuote(command)}; printf '\\036LAB_DONE:%s\\037\\n' "$?"\n` }) + '\n');
  }
  return consoleState();
}
export async function openConsoleUi(body) {
  const lane = body.lane;
  if (!['baseline', 'openshell'].includes(lane)) throw new Error('Unknown agent.');
  if (operation || session?.status !== 'ready' || [...terminals.values()].some(t => t.busy) || captures.size) throw new Error('Wait for the agents to be ready before opening OpenClaw.');
  const result = session.lanes[lane];
  operation = true;
  try {
    // Reconnect this lane's own forward if it stopped; the other lane is untouched.
    if (lane === 'openshell' && !result.uiOrigin) await connectUiForward(lane).catch(() => { throw new Error('UI forwarding is unavailable. Reset and relaunch the agents.'); });
    if (!result.uiOrigin) throw new Error('UI forwarding is unavailable. Reset and relaunch the agents.');
    await ensureGateway(lane);
    const handoff = await exec(lane, ['openclaw', 'dashboard', '--json'], 180000);
    if (handoff.code) throw new Error('Could not open the OpenClaw dashboard. Try again when the gateway is ready.');
    return { url: dashboardBrowserUrl(handoff.stdout, laneBrowserOrigin(lane, result.uiOrigin)) };
  } finally { operation = false; }
}
export async function resetConsole() {
  if (operation) throw new Error('Wait for the current session operation.');
  operation = true;
  try {
    await Promise.allSettled([...captures.values()]);
    for (const forward of uiForwards.values()) forward.close();
    uiForwards.clear();
    for (const terminal of terminals.values()) terminal.child.stdin.end();
    terminals.clear(); for (const ws of sockets) ws.close(); sockets.clear();
    const failures = [];
    for (const [lane, result] of Object.entries(session?.lanes || {})) {
      let removed;
      for (let attempt = 0; attempt < 3; attempt++) {
        removed = lane === 'baseline' ? await run('docker', ['rm', '-f', result.name]) : await run(cli, ['-g', gateway, 'sandbox', 'delete', result.name]);
        if (!removed.code) break;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 1500 * (attempt + 1)));
      }
      if (removed.code && !/no such container|not found|does not exist/i.test(removed.stderr)) failures.push(result.name);
    }
    for (const name of [session?.proxy, session?.probe].filter(Boolean)) { const removed = await run('docker', ['rm', '-f', name]); if (removed.code && !/no such container/i.test(removed.stderr)) failures.push(name); }
    localEndpointForward?.close(); localEndpointForward = undefined;
    if (failures.length) throw new Error(`Cleanup failed: ${failures.join(', ')}`);
    if (session?.directory) await unlink(resolve(session.directory, 'model.json')).catch(() => {});
    session = null;
  } finally { operation = false; }
  return consoleState();
}
export function installConsoleSockets(server) {
  const wss = new WebSocketServer({ noServer: true, maxPayload: 32768 });
  const upgrade = (req, socket, head) => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname !== '/api/lab/console/socket') return;
    const host = req.headers.host, lane = url.searchParams.get('lane');
    if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host || '') || req.headers.origin !== `http://${host}` || !terminals.has(lane) || url.searchParams.get('session') !== session?.id) { socket.write('HTTP/1.1 403 Forbidden\r\n\r\n'); socket.destroy(); return; }
    wss.handleUpgrade(req, socket, head, ws => {
      ws.lane = lane; sockets.add(ws); ws.send(JSON.stringify({ output: terminals.get(lane).output }));
      ws.on('message', raw => { try {
        const message = JSON.parse(raw), terminal = terminals.get(lane); if (!terminal) return;
        if (!operation && typeof message.input === 'string' && message.input.length <= 16000) terminal.child.stdin.write(JSON.stringify({ input: message.input }) + '\n');
        else if (Number.isInteger(message.cols) && Number.isInteger(message.rows)) terminal.child.stdin.write(JSON.stringify({ cols: message.cols, rows: message.rows }) + '\n');
      } catch { ws.close(1008); } });
      ws.on('close', () => sockets.delete(ws)); ws.on('error', () => sockets.delete(ws));
    });
  };
  server.httpServer.on('upgrade', upgrade);
  server.httpServer.on('close', () => { localEndpointForward?.close(); localEndpointForward = undefined; gatewayStartup.abort(new Error('Demo server stopped.')); server.httpServer.off('upgrade', upgrade); for (const forward of uiForwards.values()) forward.close(); uiForwards.clear(); for (const terminal of terminals.values()) terminal.child.stdin.end(); wss.close(); void resetConsole().catch(error => console.error('Console cleanup:', error.message)); });
}
