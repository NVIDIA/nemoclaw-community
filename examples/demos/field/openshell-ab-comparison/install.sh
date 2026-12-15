#!/usr/bin/env bash

# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

set -euo pipefail

usage() {
  cat <<'EOF'
Usage: bash install.sh [--check | --no-start | --help]

Default: check requirements, install npm dependencies, set up OpenShell and
Docker images, run preflight, then start the demo at http://127.0.0.1:5173.

  --check     Check host requirements only; do not install or start anything.
  --no-start  Install and set up the demo without starting the web server.
  --help      Show this help.

Run as your normal user with access to a running Docker daemon. This script
does not install system packages, Docker, API keys, or a local model server.
EOF
}

mode=start
if [ "$#" -gt 1 ]; then usage >&2; exit 2; fi
case "${1:-}" in
  '') ;;
  --check) mode=check ;;
  --no-start) mode=install ;;
  --help|-h) usage; exit 0 ;;
  *) usage >&2; exit 2 ;;
esac

cd "$(dirname "${BASH_SOURCE[0]}")"
if [ ! -f package-lock.json ] || [ ! -f scripts/setup-lab.mjs ]; then
  printf 'FAIL Repository files are missing. Run this script from a complete clone.\n' >&2
  exit 1
fi

failures=0
pass() { printf 'PASS %s\n' "$*"; }
fail() { printf 'FAIL %s\n' "$*" >&2; failures=$((failures + 1)); }
has() { command -v "$1" >/dev/null 2>&1; }

printf 'Checking demo requirements…\n'
host_os=$(uname -s)
host_arch=$(uname -m)
case "$host_os:$host_arch" in
  Linux:x86_64|Linux:aarch64|Linux:arm64|Darwin:arm64) pass "Host: $host_os $host_arch" ;;
  *) fail "Unsupported host: $host_os $host_arch. Use x64/ARM64 Linux or Apple Silicon macOS." ;;
esac

if has node; then
  if node -e 'const [major,minor]=process.versions.node.split(".").map(Number); process.exit((major===20 && minor>=19) || major>22 || (major===22 && minor>=12) ? 0 : 1)'; then
    pass "Node.js $(node --version)"
  else
    fail "Node.js $(node --version) is unsupported. Install Node.js 22.12+ (or 20.19+)."
  fi
  if ! node -e 'process.exit((process.platform==="linux" && ["x64","arm64"].includes(process.arch)) || (process.platform==="darwin" && process.arch==="arm64") ? 0 : 1)'; then
    fail 'Use a native x64/ARM64 Linux or ARM64 macOS Node.js installation for OpenShell setup.'
  fi
else
  fail 'Node.js is missing. Install Node.js 22.12+ (or 20.19+).'
fi

for tool in npm git python3 curl tar; do
  if ! has "$tool"; then
    fail "Missing $tool. Install it and rerun this script."
  else
    case "$tool" in
      npm|git|python3|curl) if "$tool" --version >/dev/null 2>&1; then pass "$tool available"; else fail "$tool is installed but cannot run."; fi ;;
      tar) pass 'tar available' ;;
    esac
  fi
done

if has docker; then
  if docker compose version >/dev/null 2>&1; then
    pass 'Docker Compose plugin available'
  else
    fail 'Docker Compose plugin is missing. Install Docker Compose v2 or newer.'
  fi
  if docker_version=$(docker info --format '{{.ServerVersion}}' 2>/dev/null); then
    docker_major=${docker_version%%.*}
    case "$docker_major" in
      ''|*[!0-9]*) fail "Could not read Docker Engine version: $docker_version" ;;
      *) if [ "$docker_major" -ge 28 ]; then pass "Docker Engine $docker_version accessible"; else fail "Docker Engine $docker_version is too old. Install Docker Engine 28+."; fi ;;
    esac
  else
    fail 'Docker daemon is unavailable. Start Docker and ensure your user can run docker info without sudo.'
  fi
else
  fail 'Docker is missing. Install Docker Engine 28+ with Compose on Linux, or current Docker Desktop on Apple Silicon macOS.'
fi

if [ "$failures" -gt 0 ]; then
  printf '\n%s requirement check(s) failed. Fix the items above and rerun bash install.sh --check.\n' "$failures" >&2
  exit 1
fi
printf '\nAll host requirements passed.\n'
if [ "$mode" = check ]; then exit 0; fi

printf '\nInstalling locked npm dependencies…\n'
npm ci
printf '\nSetting up the pinned OpenShell runtime and Docker images (first run may take several minutes)…\n'
npm run lab:setup
printf '\nChecking runtime readiness…\n'
npm run lab:preflight

printf '\nSetup complete. Demo: http://127.0.0.1:5173/\n'
printf 'Cached mode needs no model. For live mode, configure a provider or existing local model in Settings.\n'
if [ "$mode" = install ]; then
  printf 'Start the web server later with: npm run dev\n'
  exit 0
fi
printf 'Starting the web server in this terminal. Press Ctrl+C to stop it.\n'
exec npm run dev
