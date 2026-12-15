#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail
run_dir=${1:?Usage: bash v1/verify.sh DEPLOYMENT_DIRECTORY [--hosted]}
case ${2:-} in
  ''|--hosted) ;;
  *) echo 'Expected --hosted or no second argument.' >&2; exit 1 ;;
esac
[[ -d "$run_dir/state" ]] || { echo 'Deployment state directory is missing; apply the configuration first.' >&2; exit 1; }
cli=${NEMOCLAW_BIN:-nemoclaw}
exec_sandbox=("$cli" osh --state-dir "$run_dir/state" -- sandbox exec -n assistant --no-tty --)
"${exec_sandbox[@]}" /opt/analysis-venv/bin/python /opt/market-analysis-seed/scripts/tests/test_helpers.py
if [[ ${2:-} == --hosted ]]; then
  "${exec_sandbox[@]}" /bin/sh -c 'cd /sandbox/market-analysis && python3 utilities/accelerate.py run utilities/kumo_predict.py --output work/kumo.json'
  "${exec_sandbox[@]}" /bin/sh -c 'cd /sandbox/market-analysis && cache=$(mktemp -d /tmp/market-analysis-check.XXXXXX) && TMPDIR="$cache" /opt/analysis-venv/bin/python utilities/retrieve.py --query "What does Form 8-K Item 1.05 require?" --output work/retrieval.json'
fi
