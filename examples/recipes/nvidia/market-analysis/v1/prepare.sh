#!/usr/bin/env bash
# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
set -euo pipefail
# Each preparation owns a fresh identity, directory, and caller-managed volume.
trial=${1:?Usage: bash v1/prepare.sh NEW_DEPLOYMENT_DIRECTORY}
for tool in docker jq uuidgen shasum; do
  command -v "$tool" >/dev/null || { printf 'Missing required command: %s\n' "$tool" >&2; exit 1; }
done
port=${MA_GATEWAY_PORT:-18096}
cidr=${MA_NETWORK_CIDR:-10.218.0.0/24}
if ! [[ "$port" =~ ^[0-9]+$ ]] || (( 10#$port < 1024 || 10#$port > 65535 )); then
  echo 'MA_GATEWAY_PORT must be an integer from 1024 to 65535.' >&2
  exit 1
fi
gpu=${MA_GPU:-0}
case "$gpu" in
  0) image_tag=market-analysis-v1:trial ;;
  1) image_tag=market-analysis-v1:gpu ;;
  *) echo 'MA_GPU must be 0 or 1.' >&2; exit 1 ;;
esac
image=$(docker image inspect "$image_tag" --format '{{index .RepoDigests 0}}')
[[ "$image" == *@sha256:* ]] || { echo 'Build the image with v1/build.sh on a Docker engine with repository digests.' >&2; exit 1; }
mkdir "$trial"
trial=$(cd "$trial" && pwd)
uid=$(uuidgen | tr '[:upper:]' '[:lower:]')
workspace=nc-$(printf '%s' "$uid" | shasum -a 256 | cut -c 1-16)
volume=$workspace-market-analysis
engine=${DOCKER_HOST:-$(docker context inspect --format '{{.Endpoints.docker.Host}}')}
# JSON is accepted by NemoClaw's YAML parser. No credential values enter it.
jq -n --arg uid "$uid" --arg image "$image" --arg engine "$engine" \
  --argjson port "$port" --arg cidr "$cidr" --arg volume "$volume" --argjson gpu "$gpu" '
{
  apiVersion: "nemoclaw.nvidia.com/v1alpha1", kind: "NemoClawConfig",
  metadata: {name: "akf-market-analysis", uid: $uid},
  spec: {
    gateway: {management: "managed", target: {docker: {engine: $engine, port: $port, networkCIDR: $cidr}},
      config: {"openshell.drivers.docker": {allow_driver_config: true}}},
    inferenceProviders: {nvidia: {provider: "openai", api: "openai-completions",
      endpoint: "https://integrate.api.nvidia.com/v1", credential: {env: "NVIDIA_API_KEY"}}},
    integrations: {
      embeddings: {kind: "api", endpoints: ["https://integrate.api.nvidia.com/v1/embeddings"],
        credential: {env: "NVIDIA_API_KEY"}, sandboxEnv: "NVIDIA_INFERENCE_API_KEY"},
      "ai-api": {kind: "api", endpoints: [
        "https://ai.api.nvidia.com/v1/retrieval/nvidia/nemotron-3.5-rerank-8b/reranking",
        "https://ai.api.nvidia.com/v1/structured-data/nvidia/kumo-relational/predictions"],
        credential: {env: "NVIDIA_API_KEY"}, sandboxEnv: "NVIDIA_AI_API_KEY"}},
    sandboxes: {assistant: ({
      image: {ref: $image}, harness: {kind: "nvidia.fabric.openclaw"},
      driverConfig: {docker: {mounts: [{type: "volume", source: $volume,
        target: "/sandbox/market-analysis", read_only: false}]}},
      agent: {name: "main", skills: {directories: [{skill: "/sandbox/market-analysis"}], duplicates: "reject"},
        integrationRefs: ["embeddings", "ai-api"],
        inference: {routes: [{name: "primary", providerRef: "nvidia",
          overrides: {model: "nvidia/nemotron-3.5-lightning-30b-a3b"}}]}}} + (if $gpu == 1 then {gpus: 1} else {} end))}
  }
}' > "$trial/deployment.yaml"
jq -n --arg uid "$uid" --arg workspace "$workspace" --arg volume "$volume" \
  --arg image "$image" '{uid:$uid,workspace:$workspace,volume:$volume,image:$image}' > "$trial/identity.json"
docker volume create --label openshell.ai/sandbox-attachable=true \
  --label "openshell.ai/sandbox-attachable-workspace=$workspace" "$volume"
docker run --rm --network none --user 0 -v "$volume:/seed" --entrypoint /bin/sh "$image" \
  -c 'cp -a /opt/market-analysis-seed/skills/market-analysis/. /seed/ && chown -R 10001:10001 /seed'
printf 'Prepared %s/deployment.yaml; use state directory %s/state for every NemoClaw command.\n' "$trial" "$trial"
