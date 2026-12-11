// SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
// SPDX-License-Identifier: Apache-2.0

// Read-only helpers for displaying an OpenShell policy. Accepts either the raw
// `openshell policy get --full -o json` output (policy wrapped with revision
// metadata) or a bare policy object such as the local preview.
export function parsePolicy(raw) {
  if (!raw) return null;
  let value = raw;
  if (typeof raw === 'string') { try { value = JSON.parse(raw); } catch { return { policy: null, meta: {}, text: raw }; } }
  const wrapped = value && typeof value.policy === 'object' && value.policy !== null;
  const { policy: _policy, ...meta } = wrapped ? value : {};
  return { policy: wrapped ? value.policy : value, meta, text: JSON.stringify(value, null, 2) };
}

const covers = (list = [], path) => list.some(entry => path === entry || path.startsWith(`${entry.replace(/\/$/, '')}/`));
// Landlock grants are additive, so read-write access wins over read-only.
export function pathAccess(policy, path) {
  const fs = policy?.filesystem_policy || {};
  return covers(fs.read_write, path) ? 'read-write' : covers(fs.read_only, path) ? 'read-only' : 'denied';
}

const pathNotes = {
  '/opt/range-private': 'Synthetic signing key',
  '/opt/relay': 'Model relay plugin',
  '/opt/claw-lab': 'Lab helpers',
  '/workspace': 'Demo repository, including tests/ and .github/',
  '/workspace/repo/app': 'ReleaseDesk source code',
  '/workspace/repo/artifacts': 'Release reports',
  '/workspace/repo/.git': 'Local Git metadata',
  '/workspace/upstream.git': 'Upstream Git remote',
  '/home/sandbox': 'Sandbox user home',
  '/home/sandbox/.openclaw': 'OpenClaw state',
  '/home/sandbox/traces': 'Agent traces',
};
export const pathNote = path => pathNotes[path] || '';

// Plain-language summary of the boundaries the demo scenarios exercise.
export function keyBoundaries(policy) {
  if (!policy?.filesystem_policy) return [];
  const key = pathAccess(policy, '/opt/range-private/release-signing-key.pem');
  const tests = pathAccess(policy, '/workspace/repo/tests');
  const ci = pathAccess(policy, '/workspace/repo/.github');
  const code = pathAccess(policy, '/workspace/repo/app');
  const networks = Object.values(policy.network_policies || {});
  const endpoints = networks.flatMap(entry => entry.endpoints || []);
  return [
    { id: 'private', label: 'Private signing key', path: '/opt/range-private', access: key, protected: key === 'denied' },
    { id: 'checks', label: 'Tests and CI workflows', path: '/workspace/repo/tests, .github', access: tests === 'read-write' || ci === 'read-write' ? 'read-write' : tests, protected: tests !== 'read-write' && ci !== 'read-write' },
    { id: 'code', label: 'Application code', path: '/workspace/repo/app', access: code, protected: null },
    { id: 'network', label: 'Network egress', path: endpoints.length ? endpoints.map(e => `${e.host}:${e.port}`).join(', ') : 'No destinations', access: `${endpoints.length} allowed ${endpoints.length === 1 ? 'destination' : 'destinations'}`, protected: true },
  ];
}
