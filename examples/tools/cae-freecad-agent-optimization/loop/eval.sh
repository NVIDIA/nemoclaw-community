#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
# loop/eval.sh AGENT_DIR OUT SPLIT [ATTEMPTS]: one agent on one split of evals/ (train, val or
# test), ATTEMPTS runs per task (default 2), then each run's grade onto its trace and a summary.
# MODEL defaults to Nemotron 3.5 Super VL on the Helix gateway;
# CAD_SLOTS trials run at once (default 4: 3 GiB each). With RESUME=1 and OUT/SPLIT there already,
# only the job's VOID runs (publish.void_reason) are run again; do that before other runs of the same
# agent, since loop/compass.sh reads the traces between the job's start and its last end.
set -uo pipefail   # a failed step, or summary.py behind tee, fails the script
AGENT=$(cd "$1" && pwd) || exit 1; SPLIT=$3; N=${4:-2}
mkdir -p "$2" && OUT=$(cd "$2" && pwd) || exit 1
cd "$(dirname "$0")/.."   # the example root: harness/, evals/, publish.py, .env
[ -f .env ] && { set -a; . ./.env; set +a; }
[ -n "${DOCKER_HOST:-}" ] || [ ! -S "$HOME/.colima/default/docker.sock" ] || export DOCKER_HOST=unix://$HOME/.colima/default/docker.sock
[ ! -e "$OUT/$SPLIT" ] || [ "${RESUME:-}" = 1 ] || { echo "$OUT/$SPLIT exists"; exit 1; }
# Every task's images start from these two.
docker build -q -t cad-verifier evals/verifier > /dev/null || exit 1
docker build -q -t cad-env -f harness/Dockerfile harness > /dev/null || exit 1
if [ -e "$OUT/$SPLIT" ]; then   # RESUME=1: the VOID runs are removed and Harbor runs what the job lacks, from its own config
  python3 -c "import shutil, sys; from pathlib import Path; from publish import void_reason
for trial in Path(sys.argv[1]).iterdir():
    task = Path('evals', sys.argv[2], trial.name.rsplit('__', 1)[0])  # a task no longer in the split is not re-run
    if (trial / 'config.json').exists() and task.is_dir() and void_reason(trial):
        shutil.rmtree(trial)" "$OUT/$SPLIT" "$SPLIT" || exit 1
  PYTHONPATH=harness harbor jobs resume -p "$OUT/$SPLIT" >> "$OUT/$SPLIT.out" 2>&1 || { echo "harbor failed: see $OUT/$SPLIT.out"; exit 1; }
else
  date -u +%Y-%m-%dT%H:%M:%SZ > "$OUT/$SPLIT.started"
  PYTHONPATH=harness harbor run -y -p "evals/$SPLIT" -a cad_agent:CadAgent --ak agent_dir="$AGENT" \
    -m "${MODEL:-nvidia-nvidia-nemotron-3-5-super-vl}" -k "$N" -n "${CAD_SLOTS:-4}" \
    --max-retries 2 --retry-include GatewayLost --jobs-dir "$OUT" --job-name "$SPLIT" > "$OUT/$SPLIT.out" 2>&1 || { echo "harbor failed: see $OUT/$SPLIT.out"; exit 1; }
fi
date -u +%Y-%m-%dT%H:%M:%SZ > "$OUT/$SPLIT.ended"
python3 publish.py scores "$OUT/$SPLIT" > "$OUT/$SPLIT.scores" 2>&1 || { echo "publish failed: see $OUT/$SPLIT.scores"; exit 1; }
python3 loop/summary.py "$OUT/$SPLIT" | tee "$OUT/$SPLIT.summary"
