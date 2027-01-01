<!-- SPDX-FileCopyrightText: Copyright (c) 2027 Galaxyhub Labs Inc. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Voight Inference provider

| Catalog field | Value |
| --- | --- |
| Description | Runs an OpenClaw agent in a NemoClaw sandbox with models served by Voight through its OpenAI-compatible API. |
| Industry | ✨ Other |
| Requirements | Docker · Voight account with balance · Voight API key |
| NemoClaw | >=0.1.2 |
| Harness | OpenClaw Unpinned |
| OpenShell | Unpinned |
| Contributor | Voight |

Use this guide to deploy one OpenClaw agent with NemoClaw Agent Configs and
send its model requests to [Voight](https://voight.xyz). The guide uses the
**Other OpenAI-compatible endpoint** option in NemoClaw onboarding. It does not
add a named Voight provider to NemoClaw.

## Screenshot

![Terminal output of this guide: apply ends with the outcome succeeded, and the agent creates a file and reports that it has 22 bytes](assets/verification.png)

The output comes from the verification run on the versions listed below, without
most of the progress lines. The agent wrote the file and ran the command in the
sandbox with a Voight model.

## At A Glance

| Question | Answer |
| --- | --- |
| Category | Partner Recipe |
| Contributor or provenance | Voight |
| Use this when | You want a NemoClaw agent to use open and commercial models from one API key. |
| You will get | One sandboxed OpenClaw agent that answers requests with the Voight model you choose. |
| Runs on | A host that meets the [NemoClaw prerequisites](https://github.com/NVIDIA/NemoClaw/blob/main/docs/get-started/prerequisites.md) for a local Docker deployment |
| Requires | NemoClaw v0.1.2 or later, a running Docker engine, `curl`, `jq`, and a Voight API key with balance |
| Verified on | NemoClaw v0.1.3 · OpenClaw 2026.11.13 · OpenShell 0.1.12 · macOS 26.5.2 on Apple silicon with Docker Desktop (engine 29.4.0) · `qwen/qwen4-35b-a3b` · 2027-01-01 |
| Evidence level | live end-to-end |
| Support and maturity | Best-effort community support; see [SUPPORT.md](../../../../../SUPPORT.md). For the Voight API, write to <team@voight.xyz>. |
| External access, data, and actions | Agent prompts, file contents that the agent reads, and tool results go to `https://gateway.voight.xyz`. Each model request is charged to your Voight balance. |
| Start here | [Setup](#setup) |
| Confirm success | [Verification](#verification) |

## Cost, Credentials, And Data

- Voight is prepaid. Each model request reduces your balance, and a request
  without enough balance returns HTTP 402. Prices are in the
  [model catalog](https://voight.xyz/models).
- An OpenClaw request includes the agent instructions and tool definitions. In
  the verification run, a one-sentence prompt used about 14,300 input tokens.
- NemoClaw reads the API key from the `COMPATIBLE_API_KEY` environment variable
  and registers it with OpenShell. The deployment YAML contains the variable
  name, not the key. In the verification run, the sandbox environment contained
  an OpenShell reference instead of the key.
- Do not send data to the agent that you are not allowed to send to an external
  API.

## Setup

### 1. Install NemoClaw

Install NemoClaw v0.1.2 or later with its
[installation guide](https://github.com/NVIDIA/NemoClaw/blob/main/docs/get-started/install.md).
Then check the version and the Docker engine:

```bash
nemoclaw --version
docker version
```

### 2. Get a Voight API key

Create a key in the [Voight dashboard](https://dashboard.voight.xyz/keys), and
add balance on the [billing page](https://dashboard.voight.xyz/billing). Set the
key in the shell that will run NemoClaw. This command does not show the key or
write it to the shell history:

```bash
read -rs COMPATIBLE_API_KEY && export COMPATIBLE_API_KEY
```

Check the key. This request does not run a model:

```bash
curl --fail --silent --show-error https://gateway.voight.xyz/v1/key \
  -H "Authorization: Bearer $COMPATIBLE_API_KEY"
```

A valid key returns JSON. A key that is not valid returns HTTP 401.

### 3. Choose a model

List the model IDs and their context windows:

```bash
curl --fail --silent --show-error https://gateway.voight.xyz/v1/models |
  jq -r '.data[] | "\(.id)\t\(.context_length)"'
```

Use the exact ID. For an agent, choose a model with a context window larger than
32,768 tokens, because the agent instructions and tool definitions use part of
it. This guide uses `qwen/qwen4-35b-a3b`, which has a 131,072-token window.

### 4. Write the deployment file

Run onboarding in a new directory:

```bash
mkdir nemoclaw-voight && cd nemoclaw-voight
nemoclaw onboard --write-only --output deployment.yaml
```

Give these answers:

| Question | Answer |
| --- | --- |
| Which agent do you want to run? | **OpenClaw** |
| Name your agent | A name, such as `voight-agent` |
| Where should the sandbox run? | **Docker** |
| Which model provider should your agent use? | **Other OpenAI-compatible endpoint** |
| How much internet access should your agent start with? | **Restricted**, which allows only the model provider |
| What else may your agent reach on the internet? | Press **Enter** to add nothing |
| Where is the inference endpoint? | `https://gateway.voight.xyz/v1` |
| Which inference API should the harness speak? | **OpenAI chat completions** |
| Which model? | `qwen/qwen4-35b-a3b` |

On the review screen, press **Enter** to save the file.

### 5. Deploy the agent

Preview the changes, and then apply them. Apply downloads an agent image of
about 3 GB and starts containers:

```bash
nemoclaw plan deployment.yaml
nemoclaw apply -o json deployment.yaml > apply.json
jq -r .outcome apply.json
```

The last command prints `succeeded`.

## Verification

**Evidence level:** live end-to-end.

Send one request that makes the agent use its file and command tools. This
request is charged to your Voight balance:

```bash
AGENT=$(jq -er '.agents.assistant.agent' apply.json)
RUNTIME_ID=$(jq -er '.agents.assistant.runtimeId' apply.json)
nemoclaw osh -- sandbox exec -n assistant --no-tty -- \
  fabric-agent-ctl invoke --agent "$AGENT" --runtime-id "$RUNTIME_ID" --input - \
  > reply.json <<'JSON'
"Create the file notes.txt in your workspace with the single line: hello from the sandbox. Then run a shell command that prints the number of bytes in that file, and tell me that number."
JSON
jq -r '.status, .result.status, .result.output.response' reply.json
```

**Expected result:** two `succeeded` lines and a reply that gives the file size.
The wording changes between runs. The size is 22 bytes, or 23 bytes if the agent
ends the line with a newline:

```text
succeeded
succeeded
The file was created and the shell reports: **22 bytes**.

- `/sandbox/workspace/notes.txt` contains the single line `hello from the sandbox` (22 characters, no trailing newline).
- `wc -c` confirms: `22 /sandbox/workspace/notes.txt`.
```

**This verifies:** the sandbox reaches Voight, the API key works, and the
selected model can call the agent's file and command tools.

**This does not verify:** other Voight models, the Hermes harness, or other
container engines. Hermes requires a context window of at least 64,000 tokens.

## Cleanup

Destroy does not ask for confirmation. It removes the sandbox, its files, and
the conversation history. Preview the removal first:

```bash
nemoclaw plan --destroy
nemoclaw destroy
```

Destroy keeps the downloaded images, the gateway storage that the preview lists
under **Retained resources**, and the local `.nemoclaw` directory. To stop using
the API key, revoke it in the
[Voight dashboard](https://dashboard.voight.xyz/keys).

## Troubleshooting

| Result | Cause | Action |
| --- | --- | --- |
| HTTP 401 | The API key is missing or not valid. | Set `COMPATIBLE_API_KEY` again, and repeat the key check in step 2. |
| HTTP 402 | The account has no balance for the selected model. | Add balance on the [billing page](https://dashboard.voight.xyz/billing). |
| The model is not found | The model ID is not exact. | Copy the ID from the list in step 3. |
