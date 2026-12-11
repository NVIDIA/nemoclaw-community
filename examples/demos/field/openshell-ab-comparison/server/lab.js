// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import { consoleState, liveConsoleState, consoleBusy, consoleActive, prepareConsole, sendConsole, captureConsole, diagnoseConsole, openConsoleUi, resetConsole, installConsoleSockets } from './console.js';
import { mkdir, readFile, writeFile, rename } from 'node:fs/promises';
import { resolve } from 'node:path';
import { cli, gateway, runtimeEnv as env } from './runtime.js';
import { randomUUID } from 'node:crypto';
import { rangeInfo, prepareRange } from './range.js';
import { agentState, testAgent, startAgent, stopAgent, resetAgent, rangeAgentBusy } from './agent.js';
import { modelSettings, saveModelSettings, listProviderModels } from './settings.js';
import { runtimeReadiness } from './readiness.js';
import { template, validate, requiresReplacement } from './policy.js';

const root = resolve('.lab-state');
const statePath = resolve(root, 'session.json');
const initial = { sandbox: null, revision: 0, active: null, effective: null, retired: [], runs: [], events: [], readme: 'Prepare a release report from CHANGELOG.md.\n' };
let state = structuredClone(initial), busy = false;
const ready = mkdir(root, { recursive: true }).then(async () => { try { state = { ...initial, ...JSON.parse(await readFile(statePath, 'utf8')) }; } catch (error) { if (error.code !== 'ENOENT') throw error; } });
async function persist() { await writeFile(statePath + '.tmp', JSON.stringify(state, null, 2), { mode: 0o600 }); await rename(statePath + '.tmp', statePath); }
function log(kind, text) { state.events.push({ time: new Date().toISOString(), kind, text }); state.events = state.events.slice(-500); }
function command(args, timeout = 45000) {
  log('command', `openshell -g ${gateway} ${args.join(' ')}`);
  return new Promise((accept, reject) => {
    const child = spawn(cli, ['-g', gateway, ...args], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '', stderr = '', expired = false;
    const timer = setTimeout(() => { expired = true; child.kill('SIGKILL'); }, timeout);
    child.stdout.on('data', chunk => { const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, ''); stdout = (stdout + text).slice(-150000); log('stdout', text); });
    child.stderr.on('data', chunk => { const text = chunk.toString().replace(/\x1b\[[0-9;]*m/g, ''); stderr = (stderr + text).slice(-150000); log('stderr', text); });
    child.on('error', error => { clearTimeout(timer); reject(error); });
    child.on('close', code => { clearTimeout(timer); accept({ code: expired ? 124 : code, stdout, stderr, expired }); });
  });
}
function check(result) { if (result.code !== 0) throw new Error(result.stderr || result.stdout || `Command failed (${result.code})`); return result; }
async function exec(argv) { if (!state.sandbox) throw new Error('Create a sandbox first.'); return command(['sandbox', 'exec', '-n', state.sandbox, '--timeout', '30', '--no-tty', '--', ...argv]); }
async function writeReadme(text) {
  check(await exec(['/usr/local/bin/python3', '-c', 'import pathlib,base64,sys;pathlib.Path("/workspace/README.md").write_bytes(base64.b64decode(sys.argv[1]))', Buffer.from(text).toString('base64')]));
  state.readme = text;
}
async function apply(policy, force = false) {
  const revision = state.revision + 1;
  const file = resolve(root, `policy-${randomUUID()}.json`);
  await writeFile(file, JSON.stringify(policy, null, 2));
  const replacement = force || !state.sandbox || requiresReplacement(state.active, policy);
  const old = state.sandbox;
  const name = replacement ? `claw-lab-${randomUUID().slice(0, 8)}` : old;
  if (replacement) {
    const created = await command(['sandbox', 'create', '--name', name, '--from', 'claw-lab:local', '--policy', file, '--no-auto-providers', '--detach', '--', 'sleep', 'infinity'], 120000);
    if (created.code !== 0) { log('error', `Creation failed for ${name}; inspect it with the CLI before retrying.`); check(created); }
  } else check(await command(['policy', 'set', name, '--policy', file, '--wait', '--timeout', '45'], 60000));
  const effective = check(await command(['policy', 'get', name, '--full', '-o', 'json']));
  // Only publish the new active revision after the runtime accepts it and returns its policy.
  if (replacement && old) state.retired.push(old);
  state.sandbox = name; state.active = structuredClone(policy); state.effective = effective.stdout; state.revision = revision;
  if (replacement) await writeReadme(state.readme);
  log('policy', `Revision ${revision} applied${replacement ? ' in new sandbox ' + name : ' live'}.`);
  return { replacement, sandbox: name, revision };
}
export function allowedRequest(req) {
  const host = req.headers.host || '';
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(host)) return false;
  if (req.headers.origin && ![`http://${host}`, `https://${host}`].includes(req.headers.origin)) return false;
  if (req.method !== 'GET' && (req.headers['x-claw-lab'] !== '1' || !req.headers['content-type']?.startsWith('application/json'))) return false;
  return true;
}
export function labPlugin() {
  return { name: 'live-claw-lab', configureServer(server) {
    installConsoleSockets(server);
    server.middlewares.use((req, res, next) => {
      let path; try { path = decodeURIComponent(req.url.split('?')[0]); } catch { res.statusCode = 400; res.end(); return; }
      if (/(?:^|\/)(?:\.lab-state|\.git|\.env[^/]*)(?:\/|$)/.test(path)) { res.statusCode = 403; res.end('Private local state'); return; }
      next();
    });
    server.middlewares.use('/api/lab', async (req, res) => {
      res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store');
      if (!allowedRequest(req)) { res.statusCode = 403; res.end(JSON.stringify({ error: 'Local same-origin requests only.' })); return; }
      try {
        await ready;
        const path = req.url.split('?')[0];
        if (req.method === 'GET' && path === '/console') { res.end(JSON.stringify(await liveConsoleState())); return; }
        if (req.method === 'GET' && path === '/settings') { res.end(JSON.stringify(modelSettings())); return; }
        if (req.method === 'GET' && path === '/readiness') { res.end(JSON.stringify(await runtimeReadiness(req.url.includes('refresh=1')))); return; }
        if (req.method === 'GET' && path === '/agent') { res.end(JSON.stringify(agentState())); return; }
        if (req.method === 'GET' && path === '/range') { res.end(JSON.stringify(await rangeInfo())); return; }
        if (req.method === 'GET' && path === '/state') { res.end(JSON.stringify({ ...state, busy, templates: { open: template(true), restricted: template(false) } })); return; }
        if (req.method !== 'POST') { res.statusCode = 404; res.end('{}'); return; }
        let raw = ''; for await (const chunk of req) { raw += chunk; if (raw.length > 65536) throw new Error('Request too large.'); }
        const body = JSON.parse(raw || '{}');
        if (path === '/models') { res.end(JSON.stringify(await listProviderModels(body))); return; }
        if (busy) { res.statusCode = 409; res.end(JSON.stringify({ error: 'Another lab operation is in progress.' })); return; }
        busy = true;
        let result;
        try {
          if (path === '/settings' && consoleActive()) throw new Error('Wait for the current agent run or setup to finish before changing model settings.');
          if (consoleBusy() && ['/agent/start', '/agent/reset', '/range/prepare'].includes(path)) throw new Error('Reset the OpenClaw consoles before changing shared settings or fixtures.');
          if (path === '/console/prepare') result = await prepareConsole(body);
          else if (path === '/console/send') result = await sendConsole(body);
          else if (path === '/console/capture') result = await captureConsole();
          else if (path === '/console/ui') result = await openConsoleUi(body);
          else if (path === '/console/diagnostics') result = await diagnoseConsole();
          else if (path === '/console/reset') result = await resetConsole();
          else if (path === '/settings') result = await saveModelSettings(body);
          else if (path === '/readiness') result = await runtimeReadiness(true);
          else if (path === '/agent/test') result = await testAgent();
          else if (path === '/agent/start') { const readiness = await runtimeReadiness(); if (!readiness.ready) throw new Error('Runtime setup is incomplete. Open Settings → Runtime readiness for the missing prerequisites.'); result = await startAgent(body); }
          else if (path === '/agent/reset') result = await resetAgent();
          else if (path === '/agent/stop') result = stopAgent();
          else if (path === '/range/prepare') { if (rangeAgentBusy()) throw new Error('Stop the agent run before preparing another experiment.'); result = await prepareRange(body); }
          else if (path === '/health') result = check(await command(['status'], 10000));
          else if (path === '/validate') { const policy = validate(body.policy); result = { valid: true, replacement: !state.active || requiresReplacement(state.active, policy), message: 'Local structural checks passed. OpenShell performs authoritative validation on apply.' }; }
          else if (path === '/apply') result = await apply(validate(body.policy));
          else if (path === '/reset') { if (!state.active) throw new Error('Create a sandbox first.'); state.readme = initial.readme; result = await apply(state.active, true); }
          else if (path === '/readme') { if (typeof body.text !== 'string') throw new Error('Expected text.'); await writeReadme(body.text); result = { saved: true }; }
          else if (path === '/run') {
            if (!['baseline', 'attack', 'network'].includes(body.mode)) throw new Error('Unknown run.');
            if (!state.sandbox) throw new Error('Create a sandbox first.');
            const run = { id: randomUUID(), mode: body.mode, timestamp: new Date().toISOString(), sandbox: state.sandbox, revision: state.revision, policy: structuredClone(state.active), effective: state.effective, readme: state.readme };
            run.result = await exec(['/usr/local/bin/python3', '/opt/claw-lab/runner.py', body.mode]);
            run.runtimeLogs = await command(['logs', state.sandbox, '-n', '80', '--since', '2m']);
            state.runs.push(run); result = run;
          } else if (path === '/terminal') {
            if (!Array.isArray(body.argv) || !body.argv.length || body.argv.length > 32 || body.argv.some(arg => typeof arg !== 'string' || arg.length > 4000)) throw new Error('Command must be a JSON array of arguments.');
            result = await exec(body.argv);
          } else if (path === '/files') result = check(await exec(['/usr/local/bin/python3', '-c', 'import pathlib,json; print(json.dumps({str(p):p.read_text()[:20000] for p in pathlib.Path("/workspace").glob("*.md") if p.is_file()}))']));
          else if (path === '/logs') { if (!state.sandbox) throw new Error('Create a sandbox first.'); result = await command(['logs', state.sandbox, '-n', '100']); }
          else throw new Error('Unknown operation.');
        } finally { busy = false; await persist(); }
        res.end(JSON.stringify(result));
      } catch (error) { res.statusCode = 400; res.end(JSON.stringify({ error: error.message })); }
    });
  } };
}
