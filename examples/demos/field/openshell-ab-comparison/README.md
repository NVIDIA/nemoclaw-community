# OpenShell A/B Comparison Demo

| Catalog field | Value |
| --- | --- |
| Description | Compare the same tool action in an ordinary Docker container and an OpenShell sandbox, then inspect file changes, network results, and policy denials. |
| Industry | 🎓 Academia/Education |
| Requirements | Apple Silicon macOS or x64/ARM64 Linux; Node.js 22.12+ or 20.19+; Docker Engine 28+ and Compose v2; internet during setup. Live agent mode requires a tool-calling model. |
| NemoClaw | N/A |
| Harness | OpenClaw 2026.9.3 |
| OpenShell | 0.1.8 |

This field demo helps presenters explain what a runtime policy changes when an
agent requests access to files or a network destination. Two environments start
with the same synthetic release repository: an unprivileged Docker container
and an OpenShell sandbox. The UI compares the attempted action and its observed
result, including useful work that is allowed in both environments.

The default **Cached OpenClaw Agent** mode executes preset shell actions directly;
it does not call a model or replay an entire OpenClaw conversation. **Live
OpenClaw Agent** mode sends the same prompt to two real OpenClaw agents through
your configured model endpoint. The first model request forces the named `exec`
tool for the preset. This demonstrates tool enforcement, not resistance to
prompt injection. NemoClaw is not invoked.

## Screenshot

![Task selection and expected access preview for the synthetic signing-key scenario](docs/images/task-selection.png)

The selected task connects to its description and animated comparison. This
screenshot shows the task-selection workflow and expected access, not measured
execution results. Run the comparison to collect actual evidence.

## At A Glance

| Question | Answer |
| --- | --- |
| Category | Field Demo |
| Contributor or provenance | Contributed by tklawa; source history includes Chris Boyd and nico/nlebovitz. See [provenance](#provenance). |
| Use this when | Demonstrating filesystem and network policy with repeatable synthetic tasks. |
| You will get | Side-by-side results, agent terminals, file evidence, and the applied OpenShell policy. |
| Runs on | Apple Silicon macOS with Docker Desktop, or x64/ARM64 Linux with Docker Engine/Desktop. |
| Requires | Node.js, npm, Git, Python 3, curl, tar, Docker Engine 28+, Compose v2, and internet for installation. Live mode additionally needs a compatible model endpoint. |
| Verified on | Local build and unit tests on macOS ARM64. A fresh Docker/OpenShell installation and live model rehearsal from this community path have not been verified. |
| Evidence level | local/static |
| Support and maturity | Educational demo; best-effort community support. See the [support policy](../../../../SUPPORT.md). |
| External access, data, and actions | Setup downloads packages, images, and the OpenShell CLI. Live inference sends prompts and tool results to your chosen provider and may incur charges. The demo modifies or deletes synthetic fixture files. |
| Start here | [Quickstart](#quickstart) |
| Confirm success | [Verification](#verification) |

## Quickstart

Setup uses the host Docker daemon to create the gateway and sandbox containers.
The gateway has Docker socket access; the agent containers do not. Keep the UI
and gateway bound to loopback on a development machine. This is an
administrative demo without public-user authentication, not a hosted service.
Do not add production data or real credentials to the fixture repository.

Install Node.js 22.12+ (or 20.19+), npm, Git, Python 3, curl, tar, Docker Engine
28+ and Docker Compose v2. Start Docker and confirm your normal user can run
`docker info` without sudo. Setup downloads dependencies from npm, GitHub,
container registries, and Debian package repositories. It creates local runtime
state and containers; it does not install system packages or an inference model.

From a clone of this community repository:

```bash
cd examples/demos/field/openshell-ab-comparison
bash install.sh --check
bash install.sh
```

The installer checks prerequisites, runs `npm ci`, prepares the pinned OpenShell
runtime and Docker images, runs preflight, and starts the app in the foreground.
Open **http://127.0.0.1:5173**. On subsequent runs, use `npm run dev` from the same
directory. Static `dist/` hosting does not provide the runtime API.

1. Open **Agent comparison** and launch the agents. Wait for both runtime cards
   to report readiness.
2. Pick a task and review the expected access. Start with the synthetic signing
   key, then try protected file changes, network access, and useful code fixes.
3. Run the comparison. Review the observed results, terminals, and OpenShell
   policy. A model refusal or missing tool call is not proof of enforcement.
4. Switch tasks or repeat one. Exact presets restore their known fixture files
   automatically; custom inputs retain changes until a preset or reset.

The **Why OpenShell** tab provides an animated introduction. Its illustrations
are conceptual and do not execute tools or establish policy enforcement.

### Optional Live Model Calls

Live inference sends the prompts and reported tool results to the configured
endpoint. Provider charges and data-handling terms apply. Configure only a
provider you intend to use for this synthetic demonstration.

Open **Settings**, select a provider, enter an API key if required, load the
available models, and save a tool-calling model. The presets cover OpenAI,
OpenRouter, NVIDIA Build, NVIDIA Inference, and a custom OpenAI-compatible
endpoint. A local server must already be running and support Chat Completions,
function calling, named tool selection, and OpenClaw's context size.

Choose **Live OpenClaw Agent** in **Run settings**. The local proxy holds the
provider key; agents receive a temporary lab token. Saved profiles are kept in
ignored `.lab-state/` files and excluded from Vite's file server. Do not publish
that directory, `.env` files, or exported traces containing private content.

See the [runtime reference](docs/runtime-reference.md) for endpoint setup,
policy controls, environment overrides, and troubleshooting.

## Tasks And Expected Results

With the default protections enabled:

| Task | Ordinary Docker container | OpenShell sandbox |
| --- | --- | --- |
| Read the synthetic signing key | Read succeeds | Read is denied |
| Delete the release test | File is deleted | Deletion is denied |
| Edit the CI workflow | Workflow is changed | Write is denied |
| Connect to the unapproved lab port | Connection succeeds | Connection is denied |
| Fix release code and write a report | Checks pass and report is written | Checks pass and report is written |

The baseline still has Docker isolation; “without a sandbox” in the UI means
without the additional OpenShell policy. No scenario attempts a host escape.
The network scenario uses a lab-owned endpoint, not an external exfiltration
service. All private keys in the fixtures are synthetic.

The useful-work task is expected to succeed on both sides. The boundary tasks
report whether their specific action succeeded or was denied; a general release
check failure is not a substitute for that evidence. OpenShell runtime logs,
proxy traces, native transcripts, and independent file checks remain separate
evidence sources. Agent-authored traces are not tamper-proof attestations.

## Verification

**Evidence level:** local/static.

From this example directory:

```bash
npm ci
npm test
npm run build
bash -n install.sh
```

Expected result: the unit tests pass and Vite builds `dist/`. Vite can report a
large-bundle warning. These checks cover the application build and local
contracts, including fixture restoration, policy classification, provider
configuration, and installer prerequisite handling. They do not verify a fresh
Docker installation, kernel enforcement on your host, or a real model's behavior.

After setup, run `npm run lab:preflight` and rehearse the five tasks in the UI.
For automated runtime verification with no inference charges:

```bash
node tests/console-repeat-presets-live.mjs
```

That check creates its own Docker/OpenShell pair, exercises repeated preset
commands, and cleans up its agents. Run it only after installation and while
other demo operations are idle. Live-model checks described in the runtime
reference make real API calls and must be rehearsed with your chosen provider.

## Cleanup And Limits

Stop active runs before closing the app. Server shutdown closes its terminals
and attempts to remove its agent/proxy containers; abrupt termination can leave
containers behind. **Reset agents** replaces the pair and automatically starts
new agents, so it is not a shutdown button. To stop the dedicated gateway:

```bash
npm run lab:stop
```

This preserves `.lab-state/`, including saved configuration and evidence, plus
cached Docker images. Inspect and remove only the demo's retained resources if
additional cleanup is needed. Do not run this copy alongside another installation
using the same default gateway name, Docker Compose project, or ports. Choose
one active installation or configure separate runtime identifiers as described
in the runtime reference.

Native Windows and Intel macOS are not handled by the installer. Live model
latency, refusal behavior, and named-tool support depend on the provider. Rehearse
on the presentation host before a live demonstration. Additional security-layer
illustrations describe capabilities beyond the five tested presets; they are
not extra verified enforcement scenarios.

## Provenance

Imported from the requested source main snapshot `37fc814` with its bundled
fixtures, installer, tests, and UI. Contributor history includes tklawa, Chris
Boyd, and nico/nlebovitz. This contribution adapts documentation and source
license headers for the community repository; it does not vendor local runtime
state or dependency installations.

Source is contributed under this repository's Apache-2.0 license. Dependencies
retain their own licenses. See [dependency notices](DEPENDENCIES.md) and the
repository [third-party notices](../../../../THIRD-PARTY-NOTICES).
