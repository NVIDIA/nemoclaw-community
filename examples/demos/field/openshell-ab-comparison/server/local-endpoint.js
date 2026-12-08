// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export function needsLocalForward(settings) {
  if (settings.provider !== 'custom') return false;
  try { return ['localhost', '127.0.0.1', '[::1]'].includes(new URL(settings.baseUrl).hostname); }
  catch { return false; }
}

// Keep localhost resolution on the host. Only the authenticated model proxy
// receives this temporary relay credential; agent containers never receive it.
export async function startLocalEndpointForward(settings) {
  const token = randomBytes(32).toString('hex');
  const shutdown = new AbortController();
  const server = createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) { res.writeHead(401).end(); return; }
    if (req.method !== 'POST' || req.url !== '/v1/chat/completions') { res.writeHead(404).end(); return; }
    const disconnected = new AbortController();
    res.on('close', () => disconnected.abort());
    try {
      let size = 0;
      const chunks = [];
      for await (const chunk of req) {
        size += chunk.length;
        if (size > 2_000_000) { res.writeHead(413).end(); return; }
        chunks.push(chunk);
      }
      const upstream = await fetch(`${settings.baseUrl}/chat/completions`, {
        method: 'POST', redirect: 'error',
        headers: { 'Content-Type': 'application/json', ...(settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {}) },
        body: Buffer.concat(chunks),
        signal: AbortSignal.any([shutdown.signal, disconnected.signal, AbortSignal.timeout(180000)]),
      });
      res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' });
      if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res);
      else res.end();
    } catch {
      if (!res.headersSent) res.writeHead(502).end(JSON.stringify({ error: { message: 'Could not reach the local model. Check that its server is running.' } }));
      else res.destroy();
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    // Docker Desktop and Linux host-gateway route here, including when the
    // upstream model itself listens only on the host's loopback interface.
    server.listen(0, '0.0.0.0', resolve);
  });
  return {
    settings: { ...settings, baseUrl: `http://host.docker.internal:${server.address().port}/v1`, apiKey: token },
    dockerArgs: ['--add-host', 'host.docker.internal:host-gateway'],
    close() { shutdown.abort(); server.closeAllConnections(); server.close(); },
  };
}
