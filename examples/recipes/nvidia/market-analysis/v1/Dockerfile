# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
# Build context: examples/recipes/nvidia/market-analysis
ARG BASE_IMAGE=ghcr.io/nvidia/nemoclaw/v1/openclaw@sha256:7f075e75b59e49120cc3fbb4cefbb8c6b4d70bf2d71f8693bbce4006119b4b6a
FROM ghcr.io/astral-sh/uv:0.13.10@sha256:a3ea1357342c1a4bf9a0c53a3deb1b55379aefa037338d8113d5771efa01774f AS uv
FROM ${BASE_IMAGE}
COPY --from=uv /uv /usr/local/bin/uv
USER root
COPY skills/market-analysis/utilities/requirements.txt /opt/market-analysis-seed/skills/market-analysis/utilities/requirements.txt
COPY skills/market-analysis/utilities/requirements-gpu.txt /opt/market-analysis-seed/skills/market-analysis/utilities/requirements-gpu.txt
ENV UV_PYTHON_INSTALL_DIR=/opt/python
RUN uv python install 3.12.14 \
 && uv venv --python 3.12.14 /opt/analysis-venv \
 && uv pip install --python /opt/analysis-venv/bin/python --only-binary=:all: \
      -r /opt/market-analysis-seed/skills/market-analysis/utilities/requirements.txt
ARG WITH_CUDA_X=0
RUN if [ "$WITH_CUDA_X" = 1 ]; then \
      uv venv --python 3.12.14 /opt/cuda-x-venv && \
      uv pip install --python /opt/cuda-x-venv/bin/python --only-binary=:all: \
        -r /opt/market-analysis-seed/skills/market-analysis/utilities/requirements-gpu.txt; \
    fi
COPY skills /opt/market-analysis-seed/skills
COPY scripts/tests/test_helpers.py /opt/market-analysis-seed/scripts/tests/test_helpers.py
ENV CUDA_X_VENV=/opt/cuda-x-venv
ENV ANALYSIS_VENV=/opt/analysis-venv
ARG FABRIC_CATALOG
LABEL io.nemoclaw.fabric.catalog=${FABRIC_CATALOG}
USER 10001:10001
