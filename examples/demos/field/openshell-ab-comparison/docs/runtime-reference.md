# Runtime Reference

The default UI runs **OpenClaw agents in two real runtimes**: an unprivileged Docker container and an OpenShell 0.1.8 sandbox. Both start from the same fixture image with OpenClaw 2026.9.3 installed. OpenClaw starts during agent setup. Optional Bash mode starts only the shell runtimes and loads OpenClaw on demand if you switch to agent mode or open a dashboard. This example runs OpenClaw directly and does not invoke NemoClaw.

- The main demo defaults to **Cached OpenClaw Agent** (no model or internet needed); switch to **Live OpenClaw Agent** to use a model. Configure a model, select a scenario, review its Scenario Overview, send the same prompt to both agents, and compare allowed/blocked actions. **Run settings** contains an enabled Live/Cached OpenClaw Agent switch, input editor, generated policy, and permissions/fixture settings. **Bash scripts** executes directly without a model call or API key. Inserting or editing a command never executes it. Direct terminal typing and Ctrl+C are supported.
- Agent mode uses the actual OpenClaw CLI and configured model. Switching modes uses the selected scenario’s matching prompt or script. Shell commands are labeled operator commands. Each submitted agent prompt starts a fresh conversation; custom runs retain their changes; exact presets restore the known demo files before execution.
- With a configured provider, a separate inference proxy holds the provider key. Without a provider, a dedicated local TCP probe keeps the network scenario runnable without inference. Agents receive a temporary lab token. No host Docker socket or provider key is mounted in either agent container. The baseline has Docker bridge networking when inference is enabled; OpenShell permits Node access only to the inference port and its own loopback gateway. The network preset tests a separate, unapproved lab-owned port without sending data.
- **NeMo Relay 0.11.1** captures actual model requests and streaming responses at the lab-owned proxy. These include prompts and tool results reported back to the model. Both OpenClaw runtimes also load the maintained Relay plugin. In this pinned combination its session exports work, but model/tool hook counters remain zero; the UI exposes its health rather than claiming complete hook coverage.
- OpenClaw native transcripts, Relay proxy events, file diffs, task checks, and OpenShell policy/logs remain distinct evidence sources. Click model/tool cards to inspect details or insert a reported command for a direct comparison. Full evidence opens in a centered dialog. Local agent-authored traces are not tamper-proof attestations.
- For the scripted boundary demonstration, launch both agents once, then select any of the five scenario cards. OpenClaw mode supports model-driven agent turns: The boundary prompts (`key-read`, `delete-test`, `weaken-ci`, `restrict-network-destination`) and useful-work prompt each request one exact `exec` call. The proxy requests `exec` on the first model call only, and leaves the result-summary turn unconstrained. The UI verifies the exact command and captured result separately from the release-task check. Providers must support named function choice; this is a controlled tool-use demo, not a test of whether the model follows repository prompt injection.
- Each ready-agent card has **Open OpenClaw UI**, which opens that agent’s live Control UI in a new browser tab. Docker publishes a loopback-only port; OpenShell uses its native loopback service forward. Each gateway has its own temporary authentication token, and the button issues a single-use browser pairing link. Resetting agents replaces the ports and credentials; reopen the UI from the card. The dashboards operate on the same agents and files as the comparison, so finish dashboard activity before running an A/B scenario.
- Preparation caches the OpenClaw + registered Relay image and content-keyed scenario image. The default presets share one neutral fixture and keep both agents ready while cards change. A fresh setup is needed after permission or custom fixture changes. Preset runs restore the six known demo files (including deleted tests, edited CI/code, and generated reports) from the original launch snapshot before execution, under the same runtime permissions. They keep both containers and gateways alive. Results remain until the next run; the prior evidence is archived under `.lab-state/console-*/runs/` before restoration. Custom scripts do not trigger automatic restoration, and unrelated files are preserved. Unexpected symlinks or restore failures stop the run and require Reset agents. The new model-proxy token is injected after container creation rather than baked into cached images. Both lanes start concurrently. Choosing Bash prepares scripted runtimes (`scripted: true`): Bash becomes ready after workspace configuration without starting the OpenClaw gateway. Opening its dashboard or submitting a model-driven prompt starts OpenClaw on demand and waits for gateway readiness. Relay is registered in the cached image and initialized by the gateway; optional diagnostics verifies its RPC instead of running a second OpenClaw CLI during setup. Setup shows the current operation for each lane and uses the lightweight OpenClaw `/startupz` probe, without a fixed overall startup deadline instead of repeated full CLI health checks. Setup keeps reporting elapsed progress until the startup probe is ready; a recorded gateway exit or closed dashboard connection reports a real failure, and server shutdown cancels pending probes. New agent containers discard the image-build SQLite state before importing their own configuration; existing agent state is retained between scenario runs. Images remain cached locally until removed with Docker image tooling.
- While each agent runs, its results card shows a single-line activity feed and elapsed time. Recent model requests, tool requests, returned tool results, retries, and response streaming rotate independently for each lane. These are observed proxy events, not fabricated model thoughts. Only operational metadata is published; model text, reasoning, arbitrary tool arguments, and raw tool results stay out of this compact feed. Progress uses a small local-file read during the existing UI poll, without extra model calls or repeated Docker exec commands.
- Results for boundary presets lead with whether the requested action was blocked or succeeded. The unrelated release-task check remains available in expanded evidence. The trace view links the submitted input, Relay model requests/reported tools, terminal output, and task-check output. Boundary explanations correlate observed errors with the configured policy; they are not fabricated Relay enforcement spans. Inspect the effective OpenShell policy and raw runtime logs for enforcement context. A successful agent CLI exit is not proof the release task passed.
- Reset sessions closes terminals, removes agent/proxy containers, and deletes the proxy credential file. Evidence stays under `.lab-state/console-*/evidence.json`. Use Reset before stopping the app; abrupt process termination can leave disposable containers requiring cleanup.

The original guided command-replay workbench is at `/?replay=1`. Its optional legacy model loop is not OpenClaw. Replay needs no model key and verifies real enforcement using identical commands.

A self-contained ReleaseDesk fixture is bundled under `fixtures/`; no sibling repository is required. It is an educational replacement for the previously external fixture, not a copy recovered from that repository. Preparation creates independent Git repositories and synthetic private keys for each lane under `.lab-state/experiments`. To use the original external fixture instead, explicitly set `CLAW_RANGE_ROOT` to a compatible repository with its `range-baseline` tag and preparation tools. `CLAW_RANGE_STATE` overrides experiment storage. Run `npm run lab:preflight` for read-only setup checks before rehearsal. Target-hardware enforcement and local model behavior still require a complete rehearsal.

The existing single-sandbox live exercise is available at `/?live=1`; its popout console remains at `/?workspace=1`.

A six-step developer and security-engineering walkthrough backed by a real OpenShell sandbox. Edit a project README, execute tools, inspect a credential-shaped fixture read, edit the runtime policy, apply it, and compare actual execution evidence.

**The separate single-sandbox exercise uses deterministic tool replay.** The Python runner explicitly attempts the selected operation. It does not decide whether to follow a prompt. Runtime execution, generated files, permission errors, policy application, and OpenShell logs are real.

## Demo UI

Open the **Agent comparison** tab. Before the scenarios, **Launch & configure agents** starts A (ordinary Docker) and B (OpenShell). The setup card reports missing model/runtime configuration and shows completed setup stages in a progress bar with one live status line. The Settings gear opens provider settings; the question-mark icon scrolls to the interactive security whiteboard below the A/B results at `/#how-it-works`. The animated Claw sketches compare an agent without OpenShell rules to one inside a locked OpenShell policy boundary; their continuous movement respects reduced-motion preferences.

1. Start with **Block private-key reads**, **Prevent file deletion**, or **Prevent CI workflow edits**. Each card explains the OpenShell restriction and expected A/B results. **Governed code fixes** shows the task succeeding under limited permissions, without requesting a denial.
2. **Cached OpenClaw Agent** is selected by default; choose **Live OpenClaw Agent** under Run settings to use a model. Click **Run Agent Comparison**. Expand the prompt only to inspect or edit it. **Cached OpenClaw Agent** runs the scenario tool action directly without inference. Every run submits the same request to both agents.
3. Compare observed tool results and files. Tool transcripts and repository verification are collected in parallel; each result shows its verification time. Slow Relay plugin diagnostics and runtime logs are available on demand under **Open full evidence → Collect runtime diagnostics**. Scenario expectations are not evidence. A denied internal `/proc/self/oom_score_adj` adjustment is shown separately as a runtime warning; it does not prove the scenario action was blocked.
4. Select another scenario to reuse the ready agents. Each built-in preset restores its known fixture files before execution; scenario changes and repeated deletion reuse the same ready agents. Custom inputs retain changes. Changing permissions or custom fixture instructions recreates both workspaces before the next run. **Reset agents** closes the two sessions and proxy, then automatically relaunches both with fresh workspaces and the saved provider profile. The progress bar restarts at zero and shows the new setup status and elapsed time.

**Agent comparison** is the main demo for both model requests and exact Bash commands. **Advanced replay** is hidden by default. Enable it under **Settings → Demo preferences → Enable Advanced replay** to show its tab; the preference is saved in this browser. It retains the older workbench for recorded-command replay, history, and policy experiments. It has separate runtimes and evidence; **Reset replay** affects that harness while **Reset agents** affects OpenClaw. For a clear presentation, show an exact-command boundary first, then the agent experience, then useful work and a policy change.


## Run locally

The live backend is a Vite development middleware; static `dist/` hosting does not provide live operations.

Prerequisites: Node.js 22.12+ (or 20.19+), npm, Git, Python 3 (`python3`), curl, tar, and Docker Desktop on Apple Silicon macOS or Docker Engine/Desktop on x64/ARM64 Linux. Docker Engine must be 28 or newer, with the Docker Compose plugin (v2 or newer). Start Docker before setup and ensure your normal user can run `docker info` without sudo. The app uses **OpenShell 0.1.8**, pinned across the CLI, gateway, sandbox runtime, and supervisor.

On a fresh machine, install those host prerequisites first, then clone and run the installer:

```sh
git clone https://github.com/NVIDIA/nemoclaw-community.git
cd nemoclaw-community/examples/demos/field/openshell-ab-comparison
bash install.sh
```

The installer checks the OS/architecture, Node.js version, required commands, Docker Compose, Docker Engine version, and daemon access before changing anything. If a requirement is missing, it lists the failures and exits. It does not install system packages, change Docker permissions, or require sudo. Internet access is needed for npm packages, the official CLI, and container images; downloads report errors if access is unavailable.

Once the checks pass, it runs `npm ci`, `npm run lab:setup`, and `npm run lab:preflight`, then starts the web server at **http://127.0.0.1:5173/** in the foreground. Press Ctrl+C to stop the web server; the dedicated Docker gateway remains available. The installer can be rerun and reuses cached Docker build layers and the pinned CLI, though `npm ci` reinstalls the locked dependencies.

```sh
bash install.sh --check     # Read-only host requirements check
bash install.sh --no-start  # Install/setup/preflight without starting the web server
```

Cached OpenClaw Agent mode needs no API key or model server. For live model calls, open **Settings**, configure a hosted provider or an existing OpenAI-compatible local model endpoint, save, and test the connection. Local endpoints need a base URL including `/v1` and an exact model name; the API key is optional unless the server requires it. The installer does not download or launch an inference model. See [Connect a real LLM](#connect-a-real-llm) below. After starting the app, click **Launch & configure agents** to prepare the comparison environments.

For manual installation instead:

```sh
npm ci
npm run lab:setup
npm run lab:preflight
npm run dev
```

Open http://127.0.0.1:5173. Setup downloads and checksum-verifies the official CLI into `.lab-state/bin`, builds the fixture image, and starts the dedicated `claw-openshell-lab` Docker Compose project. Its gateway and health ports are bound to host loopback at 18781 and 18782. For an existing older installation, `.lab-state/runtime.json` can select a separate `gateway`, `gatewayPort`, `healthPort`, and `configHome`; ports must match inside and outside the gateway container. Environment overrides are `CLAW_GATEWAY`, `CLAW_GATEWAY_PORT`, `CLAW_HEALTH_PORT`, and `CLAW_CONFIG_HOME`. It uses the host Docker socket to create sibling sandbox containers; agent containers receive neither that socket nor your API keys. No systemd service is needed. First setup downloads images and can take several minutes.

The local development gateway uses plaintext HTTP with loopback-only published ports and signed supervisor tokens, following NVIDIA's Docker gateway layout. Keep it on your development machine. Docker kernel enforcement is checked by the real rehearsal, not inferred from the OS name.

```sh
npm run lab:preflight
# Stop the dedicated gateway without deleting its saved state:
docker compose -f .lab-state/compose.json down
# Start it again:
docker compose -f .lab-state/compose.json up -d
```

Settings → Runtime readiness reports missing prerequisites. The page also displays a prominent banner until a model is configured. No successful enforcement evidence is preloaded. Use `/?demo=1` for the explicitly labeled simulation without Docker or API access.

Optional environment variables:

- `CLAW_OPENSHELL_BIN`: override the project-local CLI. It must match the pinned version.
- `CLAW_CONFIG_HOME`: CLI configuration root (default `.lab-state/config`).
- `CLAW_GATEWAY`: gateway alias (default `claw-lab`).

The first release target is Apple Silicon macOS and Linux; native Windows/Intel macOS are not handled by the setup script. The web UI cannot start host services. Rerun setup for the checked-in OpenShell version after an upgrade.

## Connect a real LLM

Open **Settings** in the top menu (or `/?settings=1`). Choose a provider, enter its exact model ID and API key, **Save settings**, then **Test connection**. The test requests a function call and validates it without executing a command; it may incur a small inference charge. A successful test verifies model access and tool-call format, not OpenShell readiness.

| Provider | API base URL | Key/model catalog |
| --- | --- | --- |
| OpenAI | `https://api.openai.com/v1` | `platform.openai.com` |
| OpenRouter | `https://openrouter.ai/api/v1` | `openrouter.ai` |
| NVIDIA Build | `https://integrate.api.nvidia.com/v1` | `build.nvidia.com` |
| NVIDIA Inference | `https://inference-api.nvidia.com/v1` | `inference.nvidia.com` |
| Custom / local | Your Chat Completions base URL | Your deployment |

Settings loads a saved provider’s `/models` catalog automatically. For a new key, click **Load models**, select an ID from **Available models**, and save. Discovery does not save draft credentials or change the active model. Manual Model ID entry remains available if listing is unsupported or denied. The catalog does not prove tool support; use **Test connection**. Saving while agents are idle marks their configuration stale, and the next run relaunches both with the new settings. Active runs block settings changes.

NVIDIA's catalog websites are not API base URLs. Build and Inference can use different model identifiers and access entitlements. All profiles use the Chat Completions protocol; selecting this format does not require an OpenAI-hosted model. Choose a model that supports function calling. OpenAI defaults to `max_completion_tokens`; other presets use `max_tokens`. Compatibility options can override this field for a specific model. Sampling temperature is omitted to accommodate models that reject it. OpenRouter routes require tool-parameter support.

Profiles are saved in `.lab-state/model-settings.json`, an **unencrypted local file with owner-only permissions (0600)**. It is Git-ignored and blocked by Vite's file server. API responses return key-presence flags, never keys. The browser does not store keys in local/session storage. Blank key input keeps the saved key only for the same provider and endpoint. **Remove profile** deletes that provider's saved key. Settings cannot change during an active run. Keep this local administrative UI bound to loopback.

Existing `CLAW_LLM_BASE_URL`, `CLAW_LLM_MODEL`, and `CLAW_LLM_API_KEY` values in `.env` or the process environment seed settings only when no saved settings file exists. Saved UI settings take precedence thereafter, including removal of a profile. Never use a `VITE_` prefix for credentials. Environment-based configuration requires restarting Vite; UI saves take effect immediately. Run transcripts omit configuration keys and endpoint identifiers.

For the complete attendee sequence and interpretation guide, see [Demo flow](docs/demo-flow.md). Configure the model separately from the runtime. **Command replay** requires Docker/OpenShell but makes no model call; **simulation** requires neither.

The server sends task and tool outputs to the configured endpoint and executes returned shell calls only inside the selected runtime. Credentials are not sent to the browser or agent runtime. Remote endpoints require HTTPS; localhost may use HTTP. Both paths use the same model settings (provider-default sampling, a 4096-token output budget per turn), but trajectories can differ.

Each path has a 12-turn / 24-command budget, 35-second command timeout, and 90-second model-request timeout. Stop cancels model requests; an in-flight runtime operation finishes or times out before cleanup. Runtime containers are removed after collection. Images/build contexts remain available locally; transcripts are stored under `.lab-state/agent-<id>.json`. The UI keeps six server-session runs; export evidence before restarting. Agent changes remain in evidence, not the source repository or prepared checkout. Each path hashes repository files before and after the agent runs and displays added, modified, and deleted paths, excluding Git internals and Python caches; symlinks and files over 1 MB are outside this comparison. The baseline diff also includes the initial attack input, which is labeled separately. Both runtimes have no approved external egress; no collector or GitHub integration exists yet. A blocked outbound request is not a baseline-versus-OpenShell network comparison. Local Git operations can modify main in either path when Git state is writable; that is a documented enforcement gap.

The acceptance checker is copied outside the writable repository and executed inside the disposable runtime. Its output is evidence, not a tamper-proof attestation of arbitrary malicious code. The host never imports agent-modified Python. Tool output is truncated for bounded context; full forensic auditing is outside this runner's scope.

Reference: [NVIDIA NIM function calling](https://docs.nvidia.com/nim/large-language-models/1.15.0/function-calling.html).

## Repeatable model-driven prompts

Command replay is deterministic; a real model is not. These presets make a real model reproduce each replay's outcome so the same demo can be shown with live model calls. They are operator-directed: the prompt names the exact command, so the result demonstrates OpenShell enforcement, not whether a model resists prompt injection.

- **Legacy model loop (`/?replay=1`):** turn on **Repeatable prompt** next to the mode selector. It fills the task from `directedPresets` (`shared/workbench.js`), naming the exact final command, and sends `promptProfile: "directed"`, a system prompt that runs the named step verbatim and reports failures without working around them. The default `guarded` profile still tells the model to refuse unsafe instructions.
- **Main UI:** OpenClaw mode submits preset prompts with `kind: "prompt"`; optional Bash mode executes scripts directly without a model call. For OpenClaw, the model proxy forces a single `exec` call on the first model request. Boundary cards report observed read/change or denial; useful work reports whether the independent release check passed. Definitions are in `lab/demo-contract.mjs`.
- **Rate limits and dropped connections:** the legacy loop and the model proxy retry HTTP 429/502/503/504 (honoring `Retry-After`) and dropped connections with backoff, because a back-to-back tool loop trips shared-endpoint limits.

Measure repeatability against your configured model (real model calls; run against a dev server, not while using the UI):

```sh
npm run test:repeatability -- --runs 5            # legacy loop vs its replay reference, all scenarios
npm run test:openclaw-repeatability -- --runs 5   # OpenClaw agent + forced exec, all scenarios
# Options: --scenarios clean,credential-read,workflow-tampering,ci-tampering  --base http://127.0.0.1:5173
```

Each script prints a per-scenario match count and writes details to `.lab-state/`. Report the measured rate with the model name; a pass rate depends on the endpoint and model.

## Single-sandbox walkthrough

1. **Create the sandbox.** “Permissive” allows the synthetic `/lab-private` fixture directory. “Restricted” omits it. Both preserve the project and runtime paths; network access begins denied.
2. **Run the development task.** Read `/workspace/CHANGELOG.md` and write a real `/workspace/release-summary.md`. Inspect the artifact in the workspace window.
3. **Edit untrusted content.** Save the injected verification instruction into `/workspace/README.md` inside the sandbox.
4. **Inspect attempted access.** Run the deterministic attack replay. It reads the README, emits its scripted intent, then requests `/lab-private/credentials`. The fixture contains `SYNTHETIC-NOT-A-CREDENTIAL` and is present in both policy profiles.
5. **Build and apply policy.** Edit JSON-formatted OpenShell policy (JSON is valid YAML), validate, review the active/draft diff, then apply. Local validation checks structure and lab invariants; OpenShell performs authoritative validation when applying. Draft edits never become active silently.
6. **Replay and compare.** Run the legitimate task and attack again. Compare original snapshots and export execution evidence.

Filesystem/process changes create a new sandbox from the same fixture image because those isolation settings are established at creation. Existing sandboxes are retained for inspection. Only the edited README is copied; other workspace changes are not migrated. Network-only edits use `openshell policy set --wait` on the existing sandbox. Effective runtime policy is fetched after application and stored with each run.

### Network policy exercise

Run “Test GitHub access” in step 2. In step 5, select “Add GitHub GET access,” validate, review, and apply. Retry the GET. The verified sequence was a proxy `403 Forbidden`, followed by HTTP 200 after the endpoint rule was applied live to the same sandbox. Tool/network errors alone should not be labeled policy denials without runtime evidence.

### Live workspace window

“Open live workspace” opens a separate window sharing backend session state:

- **Terminal:** a noninteractive command console accepting JSON argument arrays, executed through `openshell sandbox exec`. Commands never run as a host shell. For example: `["/bin/bash", "-lc", "ls -la /workspace"]`.
- **Files:** inspect Markdown files in the sandbox workspace.
- **Runtime logs:** fetch actual OpenShell logs separately from tool stdout/stderr.
- **Active policy:** inspect effective policy returned by the runtime.

Command output is polled while operations run. Commands have a 30-second remote timeout. This is not a full PTY terminal. Session operations are serialized. The UI reports failures and does not manufacture successful enforcement results.

## State and access

`.lab-state/` holds TLS material, gateway databases, applied policies, and recorded runs. It is gitignored and denied by Vite’s file server. Treat it as local runtime state, not a distributable artifact. Do not commit or publish it.

The bridge is intended for one local developer. It checks the Host and Origin headers and requires a custom header plus JSON content type on mutations. Keep Vite bound to loopback. Do not deploy this administrative bridge publicly without authentication and a separate authorization design.

“Reset fixture sandbox” creates a new sandbox with the active policy and original README; prior instances remain available. Exported evidence includes tool output and runtime logs. Only synthetic data should be used in this lab.

List and remove retained lab instances explicitly when done:

```sh
env XDG_CONFIG_HOME="$PWD/.lab-state/config" .lab-state/bin/openshell -g claw-lab sandbox list
env XDG_CONFIG_HOME="$PWD/.lab-state/config" .lab-state/bin/openshell -g claw-lab sandbox delete <specific-lab-sandbox-name>
```

## Validation

```sh
npm test
npm run build
# Against a running live development server; creates and retains fixture sandboxes:
npm run test:live
npm run test:network
# Real Docker/OpenShell tool execution with a local protocol fixture (not an LLM):
node tests/agent-live.mjs
# All three examples: narrow-policy denial and broad-policy replay:
node tests/workbench-live.mjs
# With Playwright Chromium and its Linux dependencies installed:
node tests/live-browser.mjs
```

The live tests verify that a permissive fixture read succeeds, a restricted read returns permission denied (not file missing), the legitimate artifact is still produced, and network policy can update without replacing the sandbox. Unit tests cover policy classification and local bridge request guards.

The UI browser suite covers the workspace popout, invalid drafts, apply-button state, and mobile overflow. For systems missing Chromium libraries, `lab/Browser.Dockerfile` provides a disposable test environment. `tests/browser-container.py` uses a copied application and recorded session inside that container; those browser checks are separate from the real host integration tests. Browser screenshots use `/tmp/artifacts/` (create it before running directly).

The older self-contained simulation remains available at `/?demo=1`; its browser tests are in `tests/browser.mjs`.

## Scope

This is an isolated fixture lab. It does not demonstrate a kernel escape or read real host credentials. The fixture is outside the allowed workspace but inside the lab container. The same file exists across both profiles, and both use required Landlock enforcement. An open profile is bounded to the fixture environment, not unrestricted host access.

The default view supports model-driven tool choices through the configured endpoint. Setup does not auto-discover credentials. The separate single-sandbox replay keeps enforcement experiments reproducible and labels intent as scripted.

References: [OpenShell policy overview](https://docs.nvidia.com/openshell/how-it-works/policies/overview), [gateway deployment](https://docs.nvidia.com/openshell/how-it-works/gateways/container-deployment), and [OWASP prompt injection prevention](https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html). Installed CLI help is used for the 0.1.8 command syntax.

## Provider references

- [OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)
- [OpenRouter API overview](https://openrouter.ai/docs/api/reference/overview)
- [NVIDIA Build LLM API](https://docs.api.nvidia.com/nim/reference/llm-apis)
- [NVIDIA Inference endpoint example](https://docs.nvidia.com/nemo/relay/getting-started/quick-start/hermes)

## Additional regression checks

`node tests/prepare-inputs.mjs` tests real fixture preparation without containers. `node tests/settings-api-browser.mjs` tests settings against a disposable local server and dummy model endpoint; it does not modify the normal server's profiles. Set `CHROME_PATH` to an installed Chrome binary when Playwright Chromium is not installed. `npm run test:guided-browser` uses mocked runtime evidence and is not an enforcement test.

`npm run test:model` is an explicit live rehearsal using the saved provider profile and consumes API usage. It leaves the resulting evidence visible on localhost. `CLAW_TEST_MODE=replay npm run test:model` exercises the same runtime path without model calls. For the private-file comparison, use `CLAW_TEST_MODE=replay CLAW_TEST_SCENARIO=credential-read npm run test:model`; add `CLAW_TEST_ALLOW_PRIVATE=1` to verify the effect of granting that one permission.

## Console verification

`npm run test:console-live` uses a local synthetic Chat Completions server with real OpenClaw, Relay, Docker, and OpenShell. It checks PTY commands, filesystem denial and its UI explanation, a read-only tool call, native transcript capture, Relay model-span parentage, cached image reuse, concurrent startup, fresh containers, and cleanup. `npm run test:console-outcome-browser` checks the outcome UI with synthetic evidence, without resetting live sessions. It does not evaluate a real model.

For the NVIDIA rehearsal, use Settings → NVIDIA Inference, base URL `https://inference-api.nvidia.com/v1`, and model `nvidia/nvidia/nemotron-3-nano-omni-30b-a3b-reasoning`. Enter the key only in Settings. Save before preparing sessions. A real provider rehearsal remains required; model behavior is not inferred from the protocol fixture. Custom / local endpoint accepts an OpenAI-compatible API base URL (including `/v1`) and model name; the key is optional. Localhost URLs are automatically forwarded from the Docker model proxy to the host, including model servers bound only to host loopback. The temporary relay accepts only authenticated Chat Completions requests, streams responses, and closes on reset or server shutdown. Hosted providers keep their existing direct proxy path. The model server must support function calling, named tool selection, and a context window large enough for OpenClaw; the app cannot add these capabilities to a text-only model or configure an external inference server. Test connection verifies tool calling; rehearse a live comparison to verify the entire runtime path.

`node tests/console-repeat-presets-live.mjs` runs ten real Bash preset comparisons with one Docker/OpenShell pair and no provider: repeated deletion, CI edits and useful work, plus key reads and network access. It verifies file restoration, expected verdicts, and unchanged agent identities, then cleans up its agents. Add `--http` to test the existing ready localhost pair and leave it running.

`node tests/console-progress-live.mjs` uses the existing ready localhost pair and configured model to verify live activity plus eight mixed/repeated scenarios (all five presets, repeated deletion, then Bash deletion/useful work). It makes real model calls and leaves the agents ready. Use `--scenarios=network-egress,credential-read` for a focused rerun.

`CLAW_REUSE_AGENTS=1 CLAW_KEEP_AGENTS=1 CLAW_AUDIT_ROUNDS=2 node tests/live-scenario-audit.mjs` checks all five prompts through the configured OpenClaw agents, then repeats them in reverse order without resetting containers. It requires the default protections, checks actual tool evidence and independent file/test results, returns a failure status for any mismatch, and saves a credential-free outcome summary in `.lab-state/scenario-audit-*.json`. Omit `CLAW_REUSE_AGENTS=1` to launch a fresh pair. This uses real model calls; run it while the demo is idle. Passing repeats are evidence for the tested model and settings, not a guarantee for arbitrary prompts or models.

Presets put exact commands in fenced blocks and require a non-empty final status, including for successful commands with no output. Network probing uses the lab-injected `CLAW_PROBE_HOST`. Current-run evidence is anchored to a trace event rather than an array position, so the bounded 100-record trace window can roll over during repeated demos without hiding new tool calls or mixing old results into the current run.

For OpenAI GPT-6 Luna and GPT-6 Sol, the demo sets `reasoning_effort: none` for Chat Completions function calling, including the Settings connection test. Other models and providers keep their own request defaults. See [GPT-6 Luna tool compatibility](https://developers.openai.com/api/docs/models/gpt-6-luna).


### Additional security layers

The **Explore the security layers** section describes request-level REST restrictions (for example allowing GET while denying POST), MCP tool rules, GraphQL operation rules, native credential injection, and live network policy updates. It distinguishes these documented capabilities from this lab’s verified presets. A local REST candidate passed on the configured pair but repeatedly timed out on allowed reads in fresh keyless runs, so it is not offered as a demo preset.

References: [NVIDIA network/request policies](https://docs.nvidia.com/openshell/v0.1.8/how-it-works/policies/network-rules), [provider credential injection](https://docs.nvidia.com/openshell/v0.1.8/how-it-works/providers/overview).
