// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// OpenClaw's startup probe waits for sidecars, unlike a TCP/liveness check.
// Poll from the host through the existing loopback forwarding; avoid repeatedly
// booting the entire OpenClaw CLI while the gateway is competing for CPU.
export async function waitForGateway(origin, { signal, checkFailure = async () => {}, fetchProbe = fetch, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)), onStatus = () => {} } = {}) {
  const started = now();
  let nextCheck = started;
  while (true) {
    signal?.throwIfAborted();
    if (now() >= nextCheck) {
      await checkFailure();
      nextCheck = now() + 10000;
    }
    let status;
    try {
      const probeTimeout = AbortSignal.timeout(3000);
      const response = await fetchProbe(`${origin}/startupz`, { signal: signal ? AbortSignal.any([signal, probeTimeout]) : probeTimeout });
      const data = await response.json();
      signal?.throwIfAborted();
      if (response.ok && data.ok === true && data.status === 'started') return;
      status = data.status === 'starting' ? 'OpenClaw is finishing startup' : 'Waiting for OpenClaw startup';
    } catch { status = 'Waiting for OpenClaw to listen'; }
    signal?.throwIfAborted();
    onStatus(`${status} · ${Math.floor((now() - started) / 1000)}s elapsed`);
    await sleep(1000);
  }
}
