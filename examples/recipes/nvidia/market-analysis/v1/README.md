<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Market Analysis With NemoClaw Agent Configs

Run the Agent Knowledge Foundation market-analysis recipe directly with the published NemoClaw Agent Configs v0.1.0 bundle.
An OpenClaw agent analyzes the bundled synthetic market, calls Kumo, and retrieves SEC rule passages with Nemotron embeddings and reranking.
The default setup uses a CPU sandbox and needs no classic installation or NemoClaw source patches. An optional GPU variant is described below.

## Prerequisites

- The official native [NemoClaw Agent Configs v0.1.0 bundle](https://github.com/NVIDIA/NemoClaw/releases/tag/v0.1.0), installed using its release instructions. Check `nemoclaw --version` reports `0.1.0`.
- A running Linux Docker engine with image repository digests, Bash, jq, uuidgen, and shasum. Verified on Linux AMD64 with Docker 29.1.3 and with the macOS ARM64 client against a Linux ARM64 Docker Desktop engine (29.8.2).
- An NVIDIA Endpoints key with access to the configured Nemotron and Kumo models.
- Build-time access to GHCR, Python downloads, and PyPI. Runtime access is described below.

The derived image keeps Fabric on its release Python interpreter and installs Python 3.12.14 separately for the Kumo client and analysis dependencies.
The image catalog advertises the resolved analysis interpreter and supplies `ANALYSIS_VENV` to the sandbox.

## Build and Prepare

Run from `examples/recipes/nvidia/market-analysis`:

```sh
bash v1/build.sh
MA_GATEWAY_PORT=18096 MA_NETWORK_CIDR=10.218.0.0/24 \
  bash v1/prepare.sh ./market-analysis-run
```

Use a free port and a private `/24` that does not overlap existing Docker networks.
The preparation script refuses an existing destination directory, creates a fresh deployment identity, and seeds a dedicated volume with the bundled skill and data.
The writable volume is owned by UID/GID `10001:10001` and approved only for that OpenShell workspace.
The skill writes its `work/` and `outputs/` files there.

The resulting `deployment.yaml` uses a local immutable image digest.
Run plan/apply on the same Docker engine; using another engine requires rebuilding or transferring the image.
Keep the generated directory and use its `state` subdirectory for every command.

## Configure and Start

Supply `NVIDIA_API_KEY` through a protected environment facility, or enter it without echoing it in Bash:

```bash
read -r -s -p 'NVIDIA Endpoints key: ' NVIDIA_API_KEY
printf '\n'
export NVIDIA_API_KEY
```

The generated configuration contains only the environment reference.
NemoClaw registers the key for inference, embeddings, and Kumo/reranking; sandbox tools receive gateway-resolved placeholders.
Do not put the key into YAML, command arguments, or tracked files.

```sh
nemoclaw plan --state-dir ./market-analysis-run/state ./market-analysis-run/deployment.yaml
nemoclaw apply --state-dir ./market-analysis-run/state ./market-analysis-run/deployment.yaml
```

Review planned changes before apply.
A new gateway's version and live Fabric capabilities can be deferred until apply; resolve missing credentials or other unexpected deferrals first.
To capture the agent identity after startup:

```sh
nemoclaw apply --non-interactive -o json \
  --state-dir ./market-analysis-run/state ./market-analysis-run/deployment.yaml \
  > ./market-analysis-run/apply.json
```

An unchanged apply reuses the deployment.
Keep the host key available when planning or applying; unset it after those operations when it is no longer needed.

## Ask the Agent

Run these commands in Bash, from the recipe directory:

```bash
agent=$(jq -er '.agents.assistant.agent' ./market-analysis-run/apply.json)
runtime=$(jq -er '.agents.assistant.runtimeId' ./market-analysis-run/apply.json)
jq -n --arg prompt 'Using the market-analysis skill, answer question 2 for the 12 most liquid issuers over the 20 sessions ending 2026-08-31. Run q2_leaders.py through accelerate.py and quote its numbers and CPU engine receipt.' '$prompt' |
  nemoclaw osh --state-dir ./market-analysis-run/state -- \
    sandbox exec -n assistant --no-tty -- \
    fabric-agent-ctl invoke --agent "$agent" --runtime-id "$runtime" --input -
```

The same skill covers all six [analysis questions](../README.md#the-six-questions).
Check the invocation's outer and inner `status` values and inspect the answer against the helper output.
Agent prose can contain errors even when its invocation succeeds.

## Optional GPU Variant on DGX Spark

Use this variant on a Linux ARM64 host with a working NVIDIA Container Toolkit/CDI setup, a GB10-compatible driver, and enough disk space for the CUDA-X wheels. The build keeps Fabric on its release interpreter, keeps the CPU/Kumo environment on Python 3.12.14, and adds a separate `/opt/cuda-x-venv` for cuDF, cuML, and nx-cugraph. The image catalog advertises the resolved GPU interpreter and `CUDA_X_VENV`. The CUDA 13 packages are taken from the checked-in `requirements-gpu.txt`; review their transitive licenses before distributing the image.

Build and prepare a fresh deployment using a free port and nonoverlapping private subnet:

```sh
MA_GPU=1 bash v1/build.sh
MA_GPU=1 MA_GATEWAY_PORT=18120 MA_NETWORK_CIDR=10.225.0.0/24 \
  bash v1/prepare.sh ./market-analysis-run-spark-gpu
```

`MA_GPU=1` selects the separate `market-analysis-v1:gpu` image and requests one GPU for sandbox `assistant`. Keep `MA_GPU` consistent between build and prepare. The deployment keeps the same volume mount and credential references as the CPU variant. Run plan/apply and the offline and hosted checks with this directory as shown above. A GPU deployment has its own identity, volume, and state.

Check the GPU stack inside the sandbox, then compare explicit GPU and CPU runs of the same helper:

```sh
RUN=./market-analysis-run-spark-gpu
nemoclaw osh --state-dir "$RUN/state" -- sandbox exec -n assistant --no-tty -- \
  /bin/sh -c 'cd /sandbox/market-analysis && python3 utilities/accelerate.py status'
nemoclaw osh --state-dir "$RUN/state" -- sandbox exec -n assistant --no-tty -- \
  /bin/sh -c 'cd /sandbox/market-analysis && python3 utilities/accelerate.py run utilities/q2_leaders.py --engine gpu'
nemoclaw osh --state-dir "$RUN/state" -- sandbox exec -n assistant --no-tty -- \
  /bin/sh -c 'cd /sandbox/market-analysis && python3 utilities/accelerate.py run utilities/q2_leaders.py --engine cpu'
```

Check `gpu_usable`, compare the calculated numbers, and inspect backend diagnostics or a profiler for actual GPU dispatch. The `accelerate.py` engine receipt only proves that CUDA-X was configured; it does not prove that individual operations ran on the GPU. Unsupported operations can fall back to the CPU. This variant still uses hosted inference, Kumo, and retrieval. Hermes and Auto Ontology require separate setup and qualification.

## Verify

Run the eleven offline helper assertions, then exercise hosted Kumo and retrieval:

```sh
bash v1/verify.sh ./market-analysis-run
bash v1/verify.sh ./market-analysis-run --hosted
```

The hosted check sends the bundled synthetic graph tables to Kumo and the rule passages/query to NVIDIA retrieval endpoints.
It uses the analysis interpreter and a fresh temporary embedding cache, so it exercises embedding calls as well as reranking.
A failed service call exits with `blocked`; no substitute result is used.

For an individual calculation:

```sh
nemoclaw osh --state-dir ./market-analysis-run/state -- \
  sandbox exec -n assistant --no-tty -- /bin/sh -c \
  'cd /sandbox/market-analysis && python3 utilities/accelerate.py run utilities/q2_leaders.py'
```

Verified from fresh builds and generated configurations with the published v0.1.0 bundles: plan/apply, eleven offline assertions, hosted Kumo and fresh embedding/reranking calls, native export, unchanged plan/apply, gateway restart recovery, destroy preview, destroy, and a no-change repeated destroy.
The AMD64 agent answered all six questions; the ARM64 agent answered question 2. Reported figures were checked against helper output, including all 27 peer pairs, ten PageRank entries, and twelve model probabilities on AMD64.
Question 6 included the retrieved filing deadline and the helper's review-first reasons. Question 1 correctly reported Auto Ontology as unavailable.
The caller-managed skill volume survived teardown and pre-existing deployments remained running. These runs do not establish repeated-answer accuracy; the agent can reformat Markdown even when the figures and PQL are correct.
After a gateway restart, inspect plan and apply again to restore an inactive agent runtime, then refresh `apply.json` before using its runtime ID.
If Fabric reports `session_recovery_required`, inspect the interrupted request and follow its recovery protocol; do not acknowledge an unknown request automatically.

## Network Access and Limits

The published bundle's `kind: api` integrations grant REST access beneath the declared URLs to the image's advertised executables, including Node.js and both Python interpreters.
The inference integration grants its `/v1/**` subtree on `integrate.api.nvidia.com`.
This setup uses those published controls; it does not reproduce the classic recipe's exact Python-only POST restrictions.
Review the effective policy with:

```sh
nemoclaw osh --state-dir ./market-analysis-run/state -- policy get assistant --full -o json
```

The API configuration declares embeddings on `integrate.api.nvidia.com` and the reranking/prediction paths on `ai.api.nvidia.com`.
All market data is synthetic. Results are proposals for human review, never investment advice or trades.
Auto Ontology and Hermes are not configured by this setup; question 1 reports Auto Ontology as blocked. GPU/CUDA-X is opt-in.
The existing [classic instructions](../README.md#classic-quickstart) describe those optional integrations separately.

## Export and Cleanup

Export configuration without credential values:

```sh
nemoclaw export --state-dir ./market-analysis-run/state > ./market-analysis-run/export.yaml
```

To remove this deployment's owned workloads, review its identity and run:

```sh
nemoclaw plan --destroy --state-dir ./market-analysis-run/state
# Review the deletion plan, then remove this deployment.
nemoclaw destroy --state-dir ./market-analysis-run/state
unset NVIDIA_API_KEY
```

The caller-managed skill volume, local image, and local configuration/state are retained independently.
Keep them while investigating failures. Remove them separately only after confirming their identity and backing up any results you need.
