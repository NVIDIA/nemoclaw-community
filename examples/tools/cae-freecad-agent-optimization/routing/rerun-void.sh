#!/usr/bin/env bash
# rerun-void.sh JOB_DIR: re-run the runs of a job lost to the gateway (VOID), then grade and summarize
# again. Same settings as loop/eval.sh: Harbor resumes the job from its own config.
set -uo pipefail
JOB=$(cd "$1" && pwd); SPLIT=$(basename "$JOB"); OUT=$(dirname "$JOB")
cd "$(dirname "$0")/.."
[ -f .env ] && { set -a; . ./.env; set +a; }
[ -n "${DOCKER_HOST:-}" ] || [ ! -S "$HOME/.colima/default/docker.sock" ] || export DOCKER_HOST=unix://$HOME/.colima/default/docker.sock
PYTHONPATH=harness harbor jobs resume -p "$JOB" -f GatewayLost >> "$OUT/$SPLIT.out" 2>&1 || { echo "harbor failed: see $OUT/$SPLIT.out"; exit 1; }
date -u +%Y-%m-%dT%H:%M:%SZ > "$OUT/$SPLIT.ended"
python3 publish.py scores "$JOB" > "$OUT/$SPLIT.scores" 2>&1 || { echo "publish failed: see $OUT/$SPLIT.scores"; exit 1; }
python3 loop/summary.py "$JOB" > "$OUT/$SPLIT.summary"; RC=$?; cat "$OUT/$SPLIT.summary"; exit $RC
