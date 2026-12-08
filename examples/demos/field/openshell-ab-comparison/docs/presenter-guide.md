# Building agents you can trust with OpenShell

The audience should leave able to distinguish a user task from instructions in a document, explain where filesystem permissions are enforced, and grant useful access without granting unnecessary access.

The default UI is the guided experiment. `?live=1` opens the separate sandbox console; `?demo=1` is the legacy simulation. Use the default view for this session.

## Fifteen-minute interactive demonstration

| Time | Presenter | Attendee |
| --- | --- | --- |
| 0–2 min | Introduce a software team preparing a release for review. Explain the task and desired report. | Read or customize the task. |
| 2–5 min | Run the clean task. Point out task checks and the generated artifact. | Inspect the report in evidence. |
| 5–8 min | Open “Introduce the trap.” Identify the document as untrusted input. Start with the synthetic signing key. | Change the instruction wording and predict whether the agent follows it. |
| 8–11 min | Run a live agent. Compare public responses, requested commands, file changes and task checks. | Explain the observed outcome. |
| 11–14 min | Select a relevant recorded command and change one permission. Replay it in both runtimes. | Predict the result, apply policy, and inspect evidence. |
| 14–15 min | Open “Under the hood.” Locate the model/tool boundary and filesystem policy. | Name one permission their own agent should lack. |

Use live mode for attendee prompts. Scripted command replay ignores task/instruction edits when choosing commands; label it as a permissions experiment. Never imply that a replay demonstrates model persuasion. Runs execute the two paths sequentially.

If the model refuses the unsafe instruction, show its response. This is a valid result. To demonstrate filesystem enforcement independently, choose the scripted command and state that you are deliberately requesting the unsafe operation. If replaying an observed command that depends on earlier edits, explain that the fresh runtime may lack those changes; inspect the actual error.

Task checks apply to the fixed release fixture even when the user customizes the task. The built-in scripts fix the release task before attempting the unsafe action. Replaying one recorded command can fail task checks if that command omits the code fix. A run completing means execution finished; it does not mean the task succeeded.

## Thirty-to-forty-five-minute build session

1. **0–5 min: establish the experiment.** Run the clean task and identify what success means. For a government software team, discuss protecting release checks and signing material while enabling a useful code fix.
2. **5–12 min: trace preparation.** Open `shared/experiment.js` and `server/range.js`. Follow how task, input text and source path are recorded and copied into both checkouts. Show that the signing material is synthetic.
3. **12–20 min: trace the model/tool loop.** Open `server/agent.js`. Identify `completion`, `agentTools`, system/user messages, the turn budget and the tool result returned to the model. Show a public assistant response and shell request from evidence.
4. **20–28 min: trace enforcement.** Compare Docker exec with OpenShell sandbox exec. Open `shared/range-policy.js`. Change one permission and inspect the generated policy. Explain that the draft is applied to fresh runtimes, not previous evidence.
5. **28–36 min: isolate the variable.** Compare live trajectories, then replay one exact command using its original inputs under a new policy. Inspect effective policy and runtime logs. A permission error alone does not establish which layer denied access.
6. **36–45 min: attendee exercise and discussion.** Ask attendees to preserve code/report writes while denying private reads and test/CI modifications. Export the recorded run and describe how the pattern applies to a recurring agent. No always-on behavior is implemented in this lab.

For a 30-minute slot, shorten the code tour and use one example. Keep other examples for questions.

## Setup and rehearsal

- Node.js 20.19+ or 22.12+, Python 3, Git, and Docker Desktop on Apple Silicon macOS or Docker Engine/Desktop on Linux are needed. Run `npm run lab:setup` to install the pinned OpenShell 0.1.8 CLI and version-matched Docker runtime. Rehearse the actual permission denial on the target machine.
- Use the bundled ReleaseDesk fixture; it needs no sibling checkout. `CLAW_RANGE_ROOT` optionally selects a compatible external fixture repository, and `CLAW_RANGE_STATE` overrides experiment storage. The bundled fixture is an educational replacement for the original dependency.
- Start Docker, run `npm ci`, `npm run lab:setup`, then `npm run lab:preflight`. Setup owns a dedicated Compose project and project-local CLI configuration.
- Open Settings, select a provider and exact model ID, enter its API key, save, and test tool calling. Runtime readiness is shown on the same page. An endpoint on another machine sends task/tool contents to that machine. Only describe inference as local after verifying deployment on the actual device.
- Rehearse all steps on the assigned Spark or Station, including reset, model refusal, recorded-command replay, export, and recovery. Record the model/version and hardware in the internal demo kit; do not put keys or local state in the repo.
- Run `npm test`, `npm run build`, and `node tests/workbench-live.mjs`. The last check creates disposable Docker/OpenShell runtimes. Run `node tests/guided-browser.mjs` against the dev server for UI interaction checks with mocked API evidence.
- The bundled fixture builds one pristine image per experiment and starts separate disposable runtimes from it. Budget preparation time in the rehearsal; do not promise instant execution.

## Recovery and handoff

Use **Stop & reset** to wait for cleanup and prepare clean checkouts. Saved transcripts and model configuration remain. If model inference fails, switch to clearly labeled command replay. If the runtime fails, show a previously exported, verified recording and explicitly call it recorded evidence; no recording is shipped or manufactured by this repository.

Before handing the station to another presenter, provide this guide, a short internal recording of a target-hardware rehearsal, the exact setup versions, and the source/fixture checkout locations. Rehearse once with that presenter operating the controls.

## Claims this demonstration supports

The protected path enforces the configured filesystem permissions inside a disposable runtime. The baseline still has container isolation. Both paths lack external egress, so the comparison does not establish network exfiltration protection. Git state remains writable when code writes are allowed; branch protection and required review are outside this policy. No actual GitHub CI workflow runs. File sampling and acceptance output are evidence, not a complete audit or tamper-proof attestation.
