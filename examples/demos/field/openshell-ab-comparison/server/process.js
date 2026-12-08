// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';
import { basename } from 'node:path';

export function processFailure(file, args, error) {
  const program = basename(file);
  const operation = program === 'docker' && args[0] ? `docker ${args[0]}` : program;
  const code = error.code || 'spawn error';
  const hint = program === 'docker' ? 'Start Docker Desktop or Docker Engine and verify access to its socket.' : 'Check that the executable is installed and can run on this machine.';
  return { code: 1, stdout: '', stderr: `Could not start ${operation} (${code}). ${hint}`, spawnError: code, program: operation };
}

export function runCommand(file, args, { env = process.env, timeout = 45000, spawnProcess = spawn, maxOutput = 50000 } = {}) {
  return new Promise(resolveResult => {
    let child;
    // execve failures such as a broken WSL mount can throw before a ChildProcess exists.
    try { child = spawnProcess(file, args, { env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] }); }
    catch (error) { resolveResult(processFailure(file, args, error)); return; }
    let stdout = '', stderr = '', settled = false, timer, grace;
    const killGroup = () => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} };
    const finish = (code, extra = {}) => {
      if (settled) return;
      settled = true; clearTimeout(timer); clearTimeout(grace);
      child.stdout?.destroy(); child.stderr?.destroy();
      resolveResult({ code, stdout, stderr, ...extra });
    };
    for (const [stream, isError] of [[child.stdout, false], [child.stderr, true]]) stream?.on('data', chunk => {
      if (isError) stderr = (stderr + chunk).slice(-maxOutput); else stdout = (stdout + chunk).slice(-maxOutput);
    });
    child.on('error', error => { const failure = processFailure(file, args, error); stderr = failure.stderr; finish(1, failure); });
    child.on('close', code => finish(code ?? 1));
    child.on('exit', code => { if (!settled) grace = setTimeout(() => { killGroup(); finish(code ?? 1); }, 250); });
    timer = setTimeout(() => { stderr += '\nRuntime command timed out.'; killGroup(); finish(124); }, timeout);
  });
}
