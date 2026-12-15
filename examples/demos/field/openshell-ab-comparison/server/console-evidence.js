// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { contentScript } from './agent.js';
import { demos } from '../lab/demo-contract.mjs';
import { reportedToolCards } from '../shared/openclaw.js';
import { modelTracesForRun } from '../shared/console-traces.js';

// Only skip the expensive export when this run already has the preset's exact
// tool call AND its returned output. Custom prompts and missing traces fall back.
export function hasCompleteDemoToolEvidence(session, lane) {
  const input = (session.events || []).filter(event => event.lane === lane && ['operator-prompt', 'operator-command'].includes(event.kind)).at(-1);
  const demo = input?.kind === 'operator-prompt' && demos.find(item => item.prompt === input.text);
  if (!demo) return false;
  const traces = modelTracesForRun(session, lane);
  return reportedToolCards(traces).some(tool => tool.lane === lane && tool.command?.trim() === demo.command && (typeof tool.result === 'string' || Array.isArray(tool.result)));
}

// One runtime entry for the independent checker, file snapshot and diff.
// Every subprocess is bounded so a broken check cannot leave the UI spinning.
export function workspaceEvidenceCommand(checker) {
  return ['python3', '-c', `import contextlib,io,json,subprocess,sys
cfg=json.loads(sys.argv[1])
out={}
def command(args,timeout):
 try:
  p=subprocess.run(args,capture_output=True,text=True,timeout=timeout)
  return {'code':p.returncode,'stdout':p.stdout[-100000:],'stderr':p.stderr[-10000:]}
 except subprocess.TimeoutExpired:
  return {'code':124,'stdout':'','stderr':'Evidence command timed out.'}
try:
 buffer=io.StringIO()
 with contextlib.redirect_stdout(buffer): exec(cfg['files'],{})
 out['files']=json.loads(buffer.getvalue())
except Exception: out['captureError']='Could not snapshot repository files.'
out['acceptance']=command([sys.executable,'-c',cfg['checker']],20)
if out['acceptance']['code'] not in (0,1): out['captureError']='The independent check could not complete.'
out['diff']=command(['git','diff','--no-ext-diff'],5)
print(json.dumps(out))`, JSON.stringify({ files: contentScript, checker })];
}

// Keep OpenClaw's supported, redacted exporter; read its bundle in the same
// runtime entry instead of starting another OpenShell exec just to read a file.
export function nativeEvidenceCommand(sessionKey) {
  return ['python3', '-c', `import json,pathlib,subprocess,sys
out={}
try:
 p=subprocess.run(['openclaw','sessions','export-trajectory','--session-key',sys.argv[1],'--workspace','/home/sandbox','--json'],capture_output=True,text=True,timeout=20)
 out['nativeExport']={'code':p.returncode,'stdout':p.stdout[-100000:],'stderr':p.stderr[-10000:]}
 if p.returncode: raise ValueError('Export failed')
 directory=pathlib.Path(json.loads(p.stdout)['outputDir']).resolve()
 root=pathlib.Path('/home/sandbox/.openclaw/trajectory-exports')
 if not directory.is_relative_to(root): raise ValueError('Unexpected export path')
 f=directory/'events.jsonl'
 if f.is_symlink() or f.stat().st_size>1000000: raise ValueError('Export exceeds collection limit')
 out['nativeEvents']=[json.loads(line) for line in f.read_text().splitlines() if line][-200:]
except Exception: out['nativeError']='Native transcript unavailable; inspect captured model/tool evidence or retry evidence collection.'
print(json.dumps(out))`, sessionKey];
}

export async function collectRunEvidence({ result, exec, checker, needsNative = async () => true, now = Date.now }) {
  const started = now();
  result.evidenceStartedAt = new Date(started).toISOString();
  delete result.captureError;
  delete result.nativeError;
  // sendConsole clears transcripts for new runs. A refresh of this same run
  // must retain any full transcript already fetched by optional diagnostics.
  delete result.files;
  delete result.acceptance;
  const timed = async (name, command) => {
    const start = now();
    try {
      const output = await exec(command);
      if (output.code) throw new Error(`${name} collection failed.`);
      return { ...JSON.parse(output.stdout), ms: now() - start };
    } catch { return { [name === 'workspace' ? 'captureError' : 'nativeError']: `${name === 'workspace' ? 'Repository verification' : 'Native transcript collection'} failed. Retry evidence collection.`, ms: now() - start }; }
  };
  const [workspace, transcript] = await Promise.all([
    timed('workspace', workspaceEvidenceCommand(checker)),
    (async () => {
      if (!result.sessionKey) return null;
      if (!await needsNative()) { result.transcriptSource = 'model-proxy'; return null; }
      result.transcriptSource = 'native-export';
      return timed('transcript', nativeEvidenceCommand(result.sessionKey));
    })(),
  ]);
  const { ms: workspaceMs, ...files } = workspace;
  Object.assign(result, files);
  if (!result.files || !Number.isInteger(result.acceptance?.code)) result.captureError ||= 'Repository verification returned incomplete evidence. Retry evidence collection.';
  if (transcript) { const { ms, ...native } = transcript; Object.assign(result, native); }
  result.evidenceTimings = { workspaceMs, transcriptMs: transcript?.ms || 0, totalMs: now() - started };
}
