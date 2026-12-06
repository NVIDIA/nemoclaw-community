#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail
recipe=$(cd "$(dirname "$0")/.." && pwd)
base=ghcr.io/nvidia/nemoclaw/v1/openclaw@sha256:7f075e75b59e49120cc3fbb4cefbb8c6b4d70bf2d71f8693bbce4006119b4b6a
docker pull "$base"
case $(docker image inspect "$base" --format '{{.Architecture}}') in
  arm64) arch=aarch64 ;;
  amd64) arch=x86_64 ;;
  *) echo 'Only Linux ARM64 and AMD64 are covered.' >&2; exit 1 ;;
esac
# OpenShell matches the resolved interpreter, not the venv symlink. API
# integrations derive executable grants from this image metadata.
catalog=$(docker image inspect "$base" --format '{{index .Config.Labels "io.nemoclaw.fabric.catalog"}}' |
  jq -c --arg python "/opt/python/cpython-3.12.14-linux-$arch-gnu/bin/python3.12" \
    '.runtime.binaries["nvidia.fabric.openclaw"] += [$python] |
     .runtime.environment.ANALYSIS_VENV = "/opt/analysis-venv"')
gpu=${MA_GPU:-0}
case "$gpu" in
  0) image=market-analysis-v1:trial ;;
  1)
    image=market-analysis-v1:gpu
    catalog=$(jq -c '.runtime.environment.CUDA_X_VENV = "/opt/cuda-x-venv"' <<< "$catalog")
    ;;
  *) echo 'MA_GPU must be 0 or 1.' >&2; exit 1 ;;
esac
docker build --build-arg "FABRIC_CATALOG=$catalog" --build-arg "WITH_CUDA_X=$gpu" -t "$image" \
  -f "$recipe/v1/Dockerfile" "$recipe"
