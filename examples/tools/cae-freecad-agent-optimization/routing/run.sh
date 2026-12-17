#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
# routing/run.sh AGENT_DIR OUT ROUTE...: one agent through NeMo Switchyard, once per route
# (a route id of routing/routes.toml), on each split of SPLITS (default: train val test), RUNS runs per task (default 2).
# Needs switchyard-server on port 4000 with --routing-log-file, and routing/keepalive.py on 4001.
# A run lost to the gateway is VOID and re-run (up to 4 times) before the next job starts.
# OUT belongs to one agent, eval, routes file (ROUTES, default routing/routes.toml: the one switchyard-server was started with)
# and RUNS: finished jobs there are kept, so a change to any needs a new OUT.
set -uo pipefail
AGENT=$1; OUT=$2; shift 2
cd "$(dirname "$0")/.."
export CAD_MODEL_URL=${CAD_MODEL_URL:-http://host.docker.internal:4001/v1}
[ -d "$AGENT" ] || { echo "no agent folder $AGENT"; exit 1; }
STUDY="$(find "$AGENT" "${ROUTES:-routing/routes.toml}" evals/train evals/val evals/test evals/verifier -type f -not -path '*__pycache__*' -not -name .DS_Store -print0 | sort -z | xargs -0 cat | cksum) runs ${RUNS:-2}"
if [ ! -e "$OUT/study" ]; then
  ! ls -d "$OUT"/*/ > /dev/null 2>&1 || { echo "STOP: $OUT holds runs with no record of their agent, eval, routes and RUNS: use a new OUT"; exit 1; }
  mkdir -p "$OUT"; echo "$STUDY" > "$OUT/study"
fi
[ "$(cat "$OUT/study")" = "$STUDY" ] || { echo "STOP: $OUT holds runs of another agent, eval, routes or RUNS: use a new OUT"; exit 1; }
curl -fsS http://127.0.0.1:4000/health > /dev/null || { echo "switchyard-server is not on port 4000"; exit 1; }
curl -fsS http://127.0.0.1:4001/health > /dev/null || { echo "routing/keepalive.py is not on port 4001"; exit 1; }
whole() { python3 -c "import json,sys; s=json.load(open('$1')); sys.exit(1 if s['void'] or s['missing'] else 0)" 2> /dev/null; }
for ROUTE in "$@"; do
  for SPLIT in ${SPLITS:-train val test}; do
    whole "$OUT/$ROUTE/$SPLIT.summary" && continue   # done before, with no VOID or missing run
    echo "== $ROUTE $SPLIT $(date -u +%H:%M)"
    for TRY in 0 1 2 3 4; do   # the first pass, then up to 4 re-runs of its VOID or missing runs
      if [ ! -e "$OUT/$ROUTE/$SPLIT" ]; then
        MODEL=$ROUTE loop/eval.sh "$AGENT" "$OUT/$ROUTE" "$SPLIT" "${RUNS:-2}" > /dev/null; RC=$?
      else
        echo "   re-running VOID or missing runs, try $TRY $(date -u +%H:%M)"
        RESUME=1 MODEL=$ROUTE loop/eval.sh "$AGENT" "$OUT/$ROUTE" "$SPLIT" "${RUNS:-2}" > /dev/null; RC=$?
      fi
      [ $RC -eq 0 ] && break
    done
    [ $RC -eq 0 ] || { echo "STOP $ROUTE $SPLIT: still VOID or incomplete after 4 re-runs"; exit 1; }
    python3 -c "import json; s=json.load(open('$OUT/$ROUTE/$SPLIT.summary')); print('  ', s['runs'], 'runs, passed', s['passed'], 'checks', s['checks'], '/', s['of'], s['per_family_passed'])"
  done
done
