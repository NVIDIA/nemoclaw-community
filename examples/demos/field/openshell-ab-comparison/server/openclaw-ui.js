// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { spawn } from 'node:child_process';

// Forward only a loopback service; OpenShell still controls the agent's egress.
// Each call owns its own forward process, so one lane's dashboard never shares
// a tunnel with the other lane. Pass a previous port to restore the same origin.
export function startUiForward({ cli, gateway, name, env, port = 0, onExit = () => {} }) {
  return new Promise((resolve, reject) => {
    const child = spawn(cli, ['-g', gateway, 'forward', 'service', name, '--target-port', '18789', '--local', `127.0.0.1:${port}`], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let settled = false, output = '';
    const timer = setTimeout(() => fail('OpenShell UI forwarding did not start.'), 15000);
    function fail(message) { if (settled) return; settled = true; clearTimeout(timer); child.kill(); reject(new Error(message)); }
    for (const stream of [child.stdout, child.stderr]) stream.on('data', chunk => {
      output = (output + chunk.toString()).slice(-4000);
      const port = output.match(/Forwarding 127\.0\.0\.1:(\d+)\s+->/);
      if (!settled && port) { settled = true; clearTimeout(timer); resolve({ origin: `http://127.0.0.1:${port[1]}`, close: () => child.kill() }); }
    });
    child.on('error', () => fail('Could not start OpenShell UI forwarding.'));
    child.on('exit', () => { if (!settled) fail('OpenShell UI forwarding stopped before it was ready.'); else onExit(); });
  });
}

export function dockerUiOrigin(output) {
  const match = output.trim().match(/^127\.0\.0\.1:(\d+)$/);
  if (!match || Number(match[1]) < 1 || Number(match[1]) > 65535) throw new Error('Docker did not publish a localhost-only OpenClaw UI port.');
  return `http://127.0.0.1:${match[1]}`;
}

// Browsers share cookies across ports on one host. Serve the two dashboards on
// different loopback host names so their sessions cannot overwrite each other.
export function laneBrowserOrigin(lane, origin) {
  return lane === 'baseline' ? origin.replace('//127.0.0.1:', '//localhost:') : origin;
}

export function dashboardBrowserUrl(output, origin) {
  const data = JSON.parse(output);
  if (!data.ok || typeof data.browserUrl !== 'string') throw new Error('OpenClaw did not issue a browser handoff.');
  const handoff = new URL(data.browserUrl), target = new URL(origin);
  if (handoff.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(handoff.hostname) || target.protocol !== 'http:' || !['localhost', '127.0.0.1'].includes(target.hostname)) throw new Error('Unexpected OpenClaw dashboard address.');
  const fragment = new URLSearchParams(handoff.hash.slice(1));
  if (fragment.has('gatewayUrl')) {
    const socket = new URL(fragment.get('gatewayUrl'));
    if (socket.protocol !== 'ws:' || !['localhost', '127.0.0.1'].includes(socket.hostname)) throw new Error('Unexpected OpenClaw WebSocket address.');
    socket.host = target.host;
    fragment.set('gatewayUrl', socket.href);
    handoff.hash = fragment.toString();
  }
  // Preserve the single-use pairing credential, never expose the shared gateway
  // secret or model-provider key. Only replace the internal gateway origin.
  return `${target.origin}${handoff.pathname}${handoff.search}${handoff.hash}`;
}
