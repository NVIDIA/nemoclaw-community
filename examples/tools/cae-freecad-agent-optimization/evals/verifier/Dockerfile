# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
# The grader's image every task's tests/Dockerfile starts from (adding the task's mesh and
# expected counts): headless FreeCAD 1.1.3 from the same layer as the agent's image
# (harness/Dockerfile), scipy, and the grader. Build it before a run (loop/eval.sh does):
#   docker build -t cad-verifier evals/verifier
FROM condaforge/miniforge3:24.11.3-2
RUN mamba install -y -q python=3.12 freecad=1.1.3 numpy && mamba clean -a -y
RUN mamba install -y -q scipy && mamba clean -a -y
COPY check.py grade.sh /verifier/
