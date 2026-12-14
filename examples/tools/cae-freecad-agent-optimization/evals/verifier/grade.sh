#!/bin/bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
# Grade /app/model.FCStd (check.py). If FreeCAD itself dies on the model, the run still gets
# a grade: every check failed, reward 0, and `grader_crashed` in metrics.json.
OUT=${OUT:-/logs/verifier}
mkdir -p "$OUT" && cd /tmp
timeout 150 freecadcmd /verifier/check.py > "$OUT/freecad.log" 2>&1
if [ ! -f "$OUT/reward.txt" ]; then
  python - <<'PY'
import os, re
out = os.environ.get('OUT', '/logs/verifier')
names = re.findall(r"'(\w+)':", re.search(r'WEIGHTS = \{(.*?)\}', open('/verifier/check.py').read(), re.S).group(1))
open(f'{out}/results', 'w').writelines(f'{n}\tFAIL\n' for n in names)
open(f'{out}/metrics.json', 'w').write('{"grader_crashed": 1}')
open(f'{out}/reward.txt', 'w').write('0.0\n')
PY
fi
cat "$OUT/reward.txt"
