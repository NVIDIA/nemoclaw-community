#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
# routing/run.sh AGENT_DIR OUT ROUTE...: one agent through NeMo Switchyard, once per route
# (a route id of routing/routes.toml), on each split of SPLITS (default: train val test), RUNS runs per task (default 2).
# Needs switchyard-server on port 4000 with --routing-log-file, and routing/keepalive.py on 4001.
# A run lost to the gateway is VOID and re-run (up to 4 times) before the next job starts.
set -uo pipefail
AGENT=$1; OUT=$2; shift 2
cd "$(dirname "$0")/.."
export CAD_MODEL_URL=${CAD_MODEL_URL:-http://host.docker.internal:4001/v1}
curl -fsS http://127.0.0.1:4000/health > /dev/null || { echo "switchyard-server is not on port 4000"; exit 1; }
curl -fsS http://127.0.0.1:4001/health > /dev/null || { echo "routing/keepalive.py is not on port 4001"; exit 1; }
void() { python3 -c "import json,sys; sys.exit(0 if json.load(open('$1'))['void'] else 1)" 2> /dev/null; }
whole() { python3 -c "import json,sys; s=json.load(open('$1')); sys.exit(1 if s['void'] or s['missing'] else 0)" 2> /dev/null; }
for ROUTE in "$@"; do
  for SPLIT in ${SPLITS:-train val test}; do
    whole "$OUT/$ROUTE/$SPLIT.summary" && continue   # done before, with no VOID or missing run
    echo "== $ROUTE $SPLIT $(date -u +%H:%M)"
    for TRY in 0 1 2 3 4; do   # the first pass, then up to 4 re-runs of its VOID runs
      if [ ! -e "$OUT/$ROUTE/$SPLIT" ]; then
        MODEL=$ROUTE loop/eval.sh "$AGENT" "$OUT/$ROUTE" "$SPLIT" "${RUNS:-2}" > /dev/null; RC=$?
      elif void "$OUT/$ROUTE/$SPLIT.summary"; then
        echo "   re-running VOID runs, try $TRY $(date -u +%H:%M)"
        RESUME=1 MODEL=$ROUTE loop/eval.sh "$AGENT" "$OUT/$ROUTE" "$SPLIT" "${RUNS:-2}" > /dev/null; RC=$?
      else
        echo "FAILED $ROUTE $SPLIT: not a VOID problem"; exit 1
      fi
      [ $RC -eq 0 ] && break
    done
    [ $RC -eq 0 ] || { echo "STOP $ROUTE $SPLIT: still VOID after 4 re-runs"; exit 1; }
    python3 -c "import json; s=json.load(open('$OUT/$ROUTE/$SPLIT.summary')); print('  ', s['runs'], 'runs, passed', s['passed'], 'checks', s['checks'], '/', s['of'], s['per_family_passed'])"
  done
done
