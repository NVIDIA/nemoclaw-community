<!-- markdownlint-disable MD013 -->
<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- markdownlint-enable MD013 -->

# CAE FreeCAD Agent Optimization

| Catalog field | Value |
| --- | --- |
| Description | Runs a CAD agent next to headless FreeCAD, traces every run to NeMo Helix, finds its failures with NeMo Compass, holds it to a proven Harbor eval built with NeMo Eval Author, keeps only changes that improve it on parts it never saw, and routes its model calls with NeMo Switchyard. |
| Industry | 🏭 Manufacturing |
| Requirements | Python 3.12+ · NeMo Helix 0.11.1 · Docker (Colima on macOS) · Harbor 0.28.0 · a coding agent · inference credentials |
| NemoClaw | N/A |
| Harness | LangChain Deep Agents 0.7.49 |
| OpenShell | N/A |

A worked, end-to-end loop for improving an AI agent that drives an engineering tool.
The agent here turns a 3D scan-like mesh of a part into an editable CAD model in
[FreeCAD](https://www.freecad.org/). Each round, the agent runs on a set of training
parts, its runs are analysed for recurring problems, a coding agent changes the agent,
and the change is kept only if it does better on parts the coding agent never saw. At
the end, the final agent is measured once on a test set.

![An input mesh of a plate with a pocket and four holes, the feature tree of the FreeCAD model the agent built from it, and its seven named dimensions; as Length, PocketLength and HoleDiameter are changed in turn, the part rebuilds to match](assets/editable-model.gif)

*What "editable" means here, on a model the final agent built: a tree of sketch-based
features with named dimensions, so that changing one dimension rebuilds the part
([results/editable_model.py](results/editable_model.py) draws it).*

Optimizing an agent has more than one lever. This example works two of them against the
same eval: the **harness** (the prompt, skills and tools around the model), improved by
the loop above, and **model routing** (which model serves each call), measured with
[NeMo Switchyard](https://github.com/NVIDIA-NeMo/switchyard) on the agent the loop built.

The agent runs on **Nemotron 3.5 Super VL**. From a two-sentence prompt that passed no
run, three kept changes in three rounds built an agent that passes all six checks on
**20 of 24** validation runs and **22 of 40** test runs, against 0 for the base agent, at
about a quarter of its tokens per run on val ([Results](#results)). On test it builds
valid, editable models of parts at sizes it never trained on.

Routing that agent between Super VL and **Claude Opus 5.5** turns cost into a dial
([Routing](#routing-cost-against-runs-passed)). On test, Super VL alone passes 5 of 8
runs for a quarter of what Opus 5.5 costs; a route that starts on Opus 5.5 and hands over
to Super VL once the build is clean passes 7 of 8 for 32% less; and a route that brings
Opus 5.5 back on errors matches it at 8 of 8. On val, routes match or beat Opus 5.5 alone
for 10% to 31% less.

## Screenshot

![Each validation mesh in blue beside the final agent's model in orange](assets/final-val.png)

The task: rebuild each blue mesh as an editable FreeCAD model. Orange is the final agent's
best run on each validation part, which no experimenter saw: revolved, prismatic, shell
and lofted parts, each in a random pose, built from sketches and PartDesign features
driven by named dimensions. The agent measured the mesh, chose the features and wrote the
code itself. Eleven of the twelve models shown pass all six checks; `shell-hard` cuts its
window as an open slot and does not. Rendered headless with
[skills/cad-experimenter/render](skills/cad-experimenter/render/).

## At A Glance

| Question | Answer |
| --- | --- |
| Category | Developer Tool |
| Contributor or provenance | NVIDIA |
| Use this when | You have a specialised agent that drives an engineering tool, and you want to find its failures in traces, hold it to a proven eval, improve it against measurement on tasks it was not tuned on, and compare what it costs on different models. |
| You will get | A containerized Deep Agents CAD agent with every run traced to Helix; Compass Insights in Studio; a proven Harbor eval of 32 parts with six checks each, split into train, val and test; a measured, round-by-round run with its final agent; and a NeMo Switchyard deployment that routes the agent between a cheap and an expensive model. |
| Runs on | Any host with Docker and NeMo Helix; verified on macOS with Colima. |
| Requires | See [Prerequisites](#prerequisites). |
| Verified on | macOS, Colima (4 CPU, 16 GiB), FreeCAD 1.1.3 (conda-forge, in the images), Deep Agents 0.7.49, NeMo Relay 0.11.3. The results were measured with NeMo Helix 0.10.0, Harbor 0.26.0, NeMo Compass 0.2.1 and the NeMo Eval Author skills of 2026-11-20; the current pins (Helix 0.11.1, Harbor 0.28.0, Compass `41ef11a`, Eval Author skills of 2026-12-14, Switchyard `6effede`) are smoke-tested end to end, and the routing study was measured on them. |
| Evidence level | Live end to end with Nemotron 3.5 Super VL (see [Results](#results)); offline unit tests for `publish.py`, the keep rule and the eval's consistency. |
| Support and maturity | Compass, Eval Author and Switchyard are research previews. [Best-effort community support](../../../SUPPORT.md). Pin versions. |
| External access, data, and actions | Installation downloads packages and images. Live runs send prompts, geometry descriptions, traces and the Ethos to your inference endpoints and write telemetry to your Helix instance. The agent runs Python it writes, inside its own container, which can reach only the Helix host. |
| Start here | [Prerequisites](#prerequisites) |
| Confirm success | [Verification](#verification) |

## Included artefacts

What each step of the loop does, and what it left in this folder. Run folders, traces and
renders of every run stay in the git-ignored `experiments/`.

| Step | What you do | Checked-in artefacts | Made by |
| --- | --- | --- | --- |
| Specify | Write what the agent is for and must not do | [ETHOS.md](ETHOS.md) | you |
| Eval | Tasks and checks, proven before use | [32 tasks in train, val and test](evals/), [splits](evals/splits.json), [proof](evals/README.md#proof) | NeMo Eval Author |
| 1 · Run and score | The agent under study on train (and val), one container per run | [every agent's grades and tokens](results/rounds.json) | [loop/eval.sh](loop/eval.sh) |
| 2 · Find problems | NeMo Compass on the round's train traces | [each round's Insights](results/insights/) | [loop/compass.sh](loop/compass.sh) |
| 3 · Check the eval | Is each Insight caught? Do passing models fit the Ethos? | [Insight-to-check trail](results/insights/README.md) | [loop/EVAL-AUTHOR.md](loop/EVAL-AUTHOR.md) |
| 4 · Experiment and keep | Candidates from train; the keep rule on val | [every candidate](results/README.md#every-candidate), [round charts](assets/rounds-val.png) | [cad-experimenter](skills/cad-experimenter/SKILL.md), [loop/summary.py](loop/summary.py) |
| Test | The final agent and the base agent, once | [test results](results/README.md#the-final-agent-on-every-split), [renders](assets/final-test.png) | [loop/eval.sh](loop/eval.sh) |
| Result | The agent the loop built | [final agent](results/final-agent/), [browser chat](chat/README.md) | the loop |
| Route | The final agent on two models, one route per strategy | [routing/](routing/), [routing results](results/routing/README.md) | NeMo Switchyard, [routing/run.sh](routing/run.sh) |

## Why this exists

General-purpose agent harnesses are strong at orchestration, but they do not carry your
domain. Turning a mesh into a **parametric CAD model** is a good example: the result has
to be a real feature tree of sketches and features, with dimensions a designer can
change. A model that looks right but cannot be edited is worthless, and an agent that
reports success is not evidence that it succeeded.

Closing that gap is **harness engineering**: changing the agent's system prompt, skills,
subagents and middleware until a general harness behaves like a specialist. Done by hand,
it is guesswork. This example makes every change answer to measurement, and measures it
on parts the change was not made for.

Which model serves each call is part of the same problem. A router sits between the agent
and its models, so in the wide sense it belongs to the harness: it decides what the model
loop runs on, turn by turn. The two also depend on each other. A better harness changes
which calls need a capable model, and a different mix of models changes which harness
works. In practice you would tune them together. This example does them in sequence so
each effect can be measured on its own: first the harness with the model fixed, then
[routing](#model-routing-with-nemo-switchyard) with the harness fixed.

![The loop as a wheel: eval, run and score, traces, Insights, candidates, keep or drop. Validation runs passing go from 0 to 20 of 24 over the kept rounds](assets/loop.gif)

### The pieces

| Piece | What it does in this example |
| --- | --- |
| **Ethos** ([ETHOS.md](ETHOS.md)) | The agent's specification in plain language: purpose, success criteria, what to do and never do, what may change. Compass, Eval Author and the experimenter all read it, and the loop optimizes what it says. |
| **Eval** ([evals/](evals/README.md)), run with **[Harbor](https://github.com/harbor-framework/harbor)** | 32 tasks (32 parts) split into **train**, **val** and **test**, each graded by six pass/fail **checks** in a separate container with no network. A run scores 1 only if every check passes. Harbor runs each trial in its own container, many in parallel. |
| **Inference provider** | Serves the models: a tool-calling model for the agent (here **Nemotron 3.5 Super VL**) and a model with structured output for Compass. |
| **[NeMo Helix](https://github.com/NVIDIA-NeMo/nemo-helix)** | The platform around the agent: an **inference gateway** in front of your provider (the agent calls one URL, without a key), **Intake**, which stores every run's trace with its score, and **Studio**, where Compass's Insights are shown. |
| **[NeMo Relay](https://github.com/NVIDIA/NeMo-Relay)** | Records each run as a trace in the open ATIF format (every model call and tool call, with the tool schemas) and sends it to Intake. |
| **[LangChain Deep Agents](https://github.com/langchain-ai/deepagents)** | The agent runtime: the model loop, a shell, skills, subagents and middleware. The agent is a folder of these ([agent/](agent/agent.yaml)). |
| **FreeCAD 1.1.3**, headless | The engineering tool the agent drives, inside the trial's container, with a virtual display for renders. |
| **[NeMo Compass](https://github.com/NVIDIA-NeMo/nemo-compass)** | NeMo Compass analyzes stored agent traces and evaluation evidence to find recurring failures, expose evaluation gaps, and prioritize what teams should improve next. Here it reads from Intake; it also reads local ATIF files and other trace stores. |
| **[NeMo Eval Author](https://github.com/NVIDIA-NeMo/eval-author)** | NeMo Eval Author measures evaluation coverage and generates candidate agent-specific tasks, environments, and verifiers to address identified coverage gaps. Here its skills guide a coding agent to build the eval from the Ethos and to review it every round, and every check is proven against empty, known-good and realistic wrong answers. |
| **[NeMo Switchyard](https://github.com/NVIDIA-NeMo/switchyard)** | A model router: the agent asks for a route by name, and Switchyard decides per call which model serves it. Here it sits between the agent and the Helix gateway and routes between a cheap and an expensive model ([Model routing](#model-routing-with-nemo-switchyard)). |
| **Coding agent** and the **experimenter** ([skills/cad-experimenter](skills/cad-experimenter/SKILL.md)) | Your coding agent (Claude Code, Codex, Cursor and others) runs Eval Author's skills and the experimenter skill, which diagnoses from the Insights and train traces and builds candidate agents. |
| **Docker** ([Colima](https://github.com/abiosoft/colima) on macOS) | Runs every trial in its own container, its network limited to the Helix host. |

How the pieces connect, for one trial and the analysis after it (grey runs on your machine,
blue in the trial's containers, green in NeMo Helix). NeMo Switchyard is in the path only
for the routing study; otherwise the agent calls the gateway directly:

```mermaid
flowchart TB
  CA["<b>Coding agent</b><br/>Eval Author · experimenter"]
  H["<b>Harbor</b><br/>runs trials in parallel"]
  C["<b>CAD agent</b><br/>Deep Agents · FreeCAD<br/>NeMo Relay traces it"]
  V["<b>Verifier</b><br/>no network<br/>6 checks"]
  P["<b>publish.py</b><br/>grade onto the trace"]
  SW["<b>NeMo Switchyard</b><br/>picks the model per call<br/>(routing study)"]
  G["<b>Helix inference<br/>gateway</b>"]
  M1(["<b>Nemotron 3.5 Super VL</b>"])
  M2(["<b>Claude Opus 5.5</b><br/>(routing study)"])
  I["<b>Helix Intake</b><br/>traces + grades"]
  CO["<b>NeMo Compass</b><br/>traces → Insights"]
  S["<b>Helix Studio</b><br/>Insights"]
  CA -. "⑦ new candidate agent" .-> H
  H -- "① start" --> C
  C -- "② model.FCStd" --> V
  V -- "③ checks" --> P
  P -- "④ grade" --> I
  C -- "trace" --> I
  C <-- "model calls" --> SW
  SW <--> G
  G <--> M1
  G <--> M2
  I -- "⑤ traces" --> CO
  CO -- "⑥ Insights" --> CA
  CO -- "Insights" --> S
  classDef host fill:#f4f3ef,stroke:#52514e,stroke-width:1.5px,color:#1b1b1a
  classDef box fill:#eef4fc,stroke:#2a78d6,stroke-width:2px,color:#1b1b1a
  classDef helix fill:#f1f6e9,stroke:#76b900,stroke-width:2px,color:#1b1b1a
  classDef model fill:#fdf0e8,stroke:#eb6834,stroke-width:2px,color:#1b1b1a
  class H,P,CO,CA,SW host
  class C,V box
  class G,I,S helix
  class M1,M2 model
```

One round of the loop:

```mermaid
flowchart TB
  E[["<b>ETHOS.md</b><br/>intent · success criteria · do · don't<br/>read by every step · updated when ③ finds a gap"]]
  subgraph R["One round"]
    direction LR
    S1["<b>① Run</b><br/>agent on <b>train</b><br/>12 parts × 1 run"]
    S2["<b>② Find problems</b><br/>NeMo Compass<br/>traces → Insights"]
    S3["<b>③ Check the eval</b><br/>NeMo Eval Author<br/>Insights caught?<br/>passing models fit<br/>the intent?"]
    S4["<b>④ Experiment</b><br/>coding agent<br/>reads train only<br/>2 candidates"]
    S5{"<b>⑤ Keep?</b><br/>on <b>val</b><br/>12 parts × 3 runs"}
    S1 --> S2 --> S3 --> S4 --> S5
    S5 -- "better: next round<br/>starts from it" --> S1
  end
  T(["<b>⑥ Test, once</b> · 8 parts × 5 runs<br/>harder parts · sizes outside the train range"])
  E <-.-> R
  R -- "budget reached, or two<br/>rounds with nothing kept" --> T
  classDef step fill:#eef4fc,stroke:#2a78d6,stroke-width:2px,color:#1b1b1a
  classDef keep fill:#fdf0e8,stroke:#eb6834,stroke-width:2px,color:#1b1b1a
  classDef ethos fill:#f1f6e9,stroke:#76b900,stroke-width:2px,color:#1b1b1a
  classDef test fill:#f4f3ef,stroke:#52514e,stroke-width:2px,color:#1b1b1a
  class S1,S2,S3,S4 step
  class S5 keep
  class E ethos
  class T test
  style R fill:#fbfbf9,stroke:#c9c7bd
```

**The experimenter is yours to design.** Steps 1 to 4 and the keep rule are general; the
experiment step is not. Here it is [cad-experimenter](skills/cad-experimenter/SKILL.md), a
skill written for this task: how to read CAD traces, render a model beside its mesh, and
test a candidate in the agent's image. For your agent, write the equivalent: what an
experimenter reads, may change, must test, and hands over.

**Why train, val and test.** An optimization loop finds whatever passes the tasks it is
measured on. If the experimenter can see the tasks a change is judged on, a change that
only fits those parts looks like progress. So the experimenters see only the **train**
parts and their traces; a change is kept on **val**, parts they never see; and **test**,
harder parts and parts at sizes outside the training range, is read once, at the end, to
say how far the agent generalizes.

**Why the Ethos and the checks matter most.** The loop optimizes what it can measure, and
it measures what the Ethos asks for. A vague Ethos lets the agent pass while missing the
point; a precise one, with clear intent, success criteria and things not to do, gives
Compass something to judge traces against and gives Eval Author something to turn into
checks. Each check closes one way to pass while getting worse
([How the eval was built](#how-the-eval-was-built)).

**Not tied to any infrastructure.** Compass is an agent that reads traces, and Eval
Author is a set of skills for a coding agent; neither prescribes how your agent is built,
which framework it uses or where it is deployed. The experiment step is delegated to your
coding agent. So the same loop fits whatever framework and infrastructure your agent
already uses. Here the agent is LangChain Deep Agents in a container per run, and nothing
is CAD-specific: swap FreeCAD for your solver, mesher or CAD kernel.

## How it runs

Each eval run (a *trial*) gets its own container, built from the
[agent's image](harness/Dockerfile) plus the task's mesh: headless FreeCAD 1.1.3 with a
virtual display, the Deep Agents runtime, NeMo Relay for tracing, and the part's mesh. A
separate container with no network grades the saved model.

| Piece | What it does |
| --- | --- |
| [agent/](agent/agent.yaml) | The agent: `agent.yaml` (name, model, a short system prompt), with `skills/` and an optional `middleware.py` beside it. This folder is all the loop changes. |
| [harness/agent.py](harness/agent.py) | Builds the Deep Agents agent from the folder: a real shell rooted at `/app`, its skills, subagents and middleware, and retries of model-gateway errors. |
| [harness/run_agent.py](harness/run_agent.py) | Inside the container: runs that agent through the Helix gateway (or a router, with `CAD_MODEL_URL`); traces the run with NeMo Relay; records a run lost to the gateway as VOID; stops it, and every process it started, at the run limit (10 minutes). |
| [harness/cad_agent.py](harness/cad_agent.py) | The Harbor agent: uploads the agent folder and the runner and starts it in each trial's container. |
| [evals/](evals/README.md) | 32 Harbor tasks with one instruction, in `train/`, `val/` and `test/`, the grader they share in `verifier/`, and the generator that made the parts. |
| [loop/](loop/) | `eval.sh` runs an agent on one split and grades it; `summary.py` applies the keep rule; `compass.sh` runs Compass on a round; [EVAL-AUTHOR.md](loop/EVAL-AUTHOR.md) is the Step 3 prompt; [START.md](loop/START.md) runs the whole loop. |
| [publish.py](publish.py) | After a job, attaches each run's grade to its trace; publishes Compass Insights to Studio. |
| [routing/](routing/) | The Switchyard deployment (`routes.toml`), a relay that keeps streamed calls open, and the scripts that run every route and price its tokens. |
| [skills/cad-experimenter](skills/cad-experimenter/SKILL.md) | The experiment step, written for this task: how one round diagnoses and builds candidates, including rendering models to look at them. Design your own for your agent. |
| [chat/](chat/README.md) | A browser chat with any agent folder: upload a mesh, watch the agent work, compare and download its model. |

**Bring your own tool.** To run the loop on your agent and tool, replace the CAD-specific
pieces and keep the loop:

| Replace | Keep |
| --- | --- |
| `agent/` (your agent: prompt, skills, middleware) | `loop/` (run, Compass, keep rule, the prompts) |
| `ETHOS.md` (what your agent is for) | `harness/` (Deep Agents in a container, retries, tracing) |
| `harness/Dockerfile` (your tool in place of FreeCAD) and each task's input | `publish.py` (grades onto traces, Insights to Studio) |
| `evals/` (your tasks and checks, built and proven with Eval Author) | `analyst.yaml` (Compass on Intake) |
| `skills/cad-experimenter` (how an experimenter reads your traces and tests a change) | `results/charts.py` (round charts from a results file), `routing/` |

The agent sees real paths: the mesh at `/app/reference.obj`, its skills under
`/agent/skills/`, and any file it writes, so a skill can ship code the agent runs with
`freecadcmd`. The container's network reaches only the Helix host, so a run cannot see
other runs, other tasks, the eval's solution, or the rest of your machine.

## Results

> These are the end results of the whole optimization: the final agent first, then the
> rounds that led to it, then [what routing adds](#routing-cost-against-runs-passed). [Start Here](#start-here) walks through running each step
> yourself; [results/](results/README.md) has every agent the loop measured.

**Final agent** ([results/final-agent](results/final-agent/agent.yaml)): a short prompt and
one skill, `mesh-to-partdesign`: a measuring tool that reads the part in its own frame
(`meshtools.py`), a build helper that makes sketch-driven PartDesign features and ties
their lengths to named dimensions (`pd.py`), and the method that uses them (`SKILL.md`).
No middleware and no subagents. On Nemotron 3.5 Super VL:

| | Base agent | Final agent |
| --- | --- | --- |
| **Val** (12 parts, 2 runs each): runs passing all six checks | 0/24 | **20/24 (83%)** |
| Val: checks passed | 21/144 | **129/144 (90%)** |
| Val: mean IoU (runs with a valid model) | 0.58 (11 runs) | **0.99** (22 runs) |
| Val: tokens per run (median) | 1.01 M | **0.24 M** |
| **Test** (8 parts, 5 runs each): runs passing all six checks | 0/40 | **22/40 (55%)** |
| Test: checks passed | 44/240 | **170/240 (71%)** |
| Test: tokens per run (median) | 1.07 M | **0.33 M** |

IoU (intersection over union) is how much the model's volume and the mesh's volume
overlap: 0 is none, 1 is identical.

A run passes only when all six checks pass; otherwise its reward is the weighted share of
the checks it passed ([evals/](evals/README.md)):

| Check | What it verifies |
| --- | --- |
| `valid` | The file opens and recomputes with no object in error, and shows exactly one visible, valid solid with no self-intersection. |
| `sketch_tree` | The solid is a PartDesign body of sketch-based features (and fillets, chamfers and patterns on them), with a driving dimension in each profile: not a scripted shape. |
| `editable` | At least two named dimensions change the solid in different ways, none drives nothing, each returns the solid to where it was when set back, and a 3% change up or down to any named dimension or typed feature length still rebuilds one solid. |
| `compact` | A designer's model, not a stack of slices: its faces, features and sketch geometry stay within a small multiple of the reference solution's. |
| `surface_match` | No point of either surface is farther from the other than 2% of the mesh's bounding-box diagonal: no whole feature is left out. |
| `iou` | IoU with the mesh ≥ 0.9, in the mesh's own position. |

### The tasks

Parametric FreeCAD parts from four families (revolved, prismatic, shell and lofted), each
in a random pose, made by the eval's [generator](evals/generator/) and proven one by one
([evals/](evals/README.md#proof)).

- **Train**, 12 parts, three per family, one of them harder: everything the experimenters
  see.
- **Val**, 12 parts from the same families with other seeds: the keep decision.
- **Test**, 8 parts, read once at the end: the harder variant of each family from a third
  seed, and four parts at sizes outside the training range.

![The mesh of every task: train, val and test](assets/generated-tasks.png)

### Val, round by round

The base agent and the agent each round kept, on val:

![Runs passing all six checks, checks passed and mean IoU of the base agent and each kept agent, on val](assets/rounds-val.png)

Tokens per run fell to about a quarter of the base agent's with the first kept change:
the skill's tools print the measurements the model otherwise worked out in long turns of
its own.

![Median tokens per run of the base agent and each kept agent, on val](assets/tokens-val.png)

### Test: new sizes and harder parts

Test is how far the agent generalizes, so it was read once, after the last round, on the
final agent and the base agent, five runs per task:

| Test slice | Base agent | Final agent |
| --- | --- | --- |
| Sizes outside the training range (4 tasks) | 0/20 | **16/20** (large prismatic and large shell 5/5, small lofted 4/5, small revolved 2/5) |
| The harder variant of each family (4 tasks) | 0/20 | **6/20** (lofted 5/5, prismatic 1/5, shell 0/5 at mean reward 0.64, revolved 0/5) |

![The final agent's best test model for each task (orange) beside its mesh (blue)](assets/final-test.png)

The agent's method transfers to sizes it never trained on: 16 of 20 runs pass on parts ten
times smaller or larger than any train part. The harder parts are where it has room to
grow: their first build comes late in the run, and 7 of the 18 failed test runs were
stopped by the 10-minute limit.

### How the agent got there

The base agent and every change the loop kept, with where in the agent folder it
changed. Every candidate, kept or dropped, is in
[results/](results/README.md#every-candidate).

| Round | Change kept | Where it changed | Val passed | Val checks |
| --- | --- | --- | --- | --- |
| start | Base agent: a two-sentence prompt, no skills | `agent.yaml` | 0/24 | 21/144 |
| 0 | Skill `mesh-to-partdesign`: measuring in the mesh's own frame, sketch-driven PartDesign building blocks, FreeCAD API pitfalls | prompt; new skill (`SKILL.md`, `meshtools.py`, `pd.py`) | 13/24 | 108/144 |
| 1 | Four readings the failing runs got wrong, stated by the measuring report: the frame along a cavity's opening, a revolved outline in drawing order, slanted flat faces, a circle with a notch or tab | skill: `SKILL.md`, `meshtools.py` | 17/24 | 111/144 |
| 2 | The build helper ties typed lengths to named dimensions itself, and lists dimensions nothing follows | skill: `pd.py`, `SKILL.md` | **20/24** | **129/144** |

**The keep rule.** A candidate is kept when, on val, it passes more runs than the agent
under study, or as many runs and more checks with no check passing fewer times
([loop/summary.py](loop/summary.py)). A run stops at its round budget or after two
rounds in a row with nothing kept.

Each round's Insights, whether the eval caught each, and what resolved it are in
[results/insights](results/insights/README.md).

### Routing: cost against runs passed

The final agent on every route of
[routing/routes.toml](routing/routes.toml): Nemotron 3.5 Super VL alone, Claude Opus 5.5
alone, and the Switchyard strategies that mix them, one run per task on val and on test.
Each point is one route: the share of runs that pass all six checks against what the route
saves on model cost compared with Opus 5.5 alone. Up and to the left is better.
[Model routing](#model-routing-with-nemo-switchyard) has the setup and the commands;
[results/routing](results/routing/README.md) has the full report.

![Runs passing all six checks against cost savings relative to Claude Opus 5.5 alone on val, one point per route](assets/routing-val.png)

![The same on test](assets/routing-test.png)

The charts show the two models alone and the six routes that tell the most; the table has every route measured.

| Route | Val passed | Val cost per run | Val against Opus 5.5 | Test passed | Test cost per run | Test against Opus 5.5 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Super VL alone | 9/12 | $0.034 | 69% less | 5/8 | $0.037 | 75% less |
| Escalation | 7/12 | $0.041 | 62% less | 4/8 | $0.053 | 64% less |
| Composite (default) | 11/12 | $0.074 | 31% less | 4/8 | $0.066 | 55% less |
| Stage (default) | 9/12 | $0.082 | 24% less | 5/8 | $0.070 | 53% less |
| **Stage (Opus until clean build)** | 11/12 | $0.085 | 21% less | 7/8 | $0.100 | 32% less |
| **Composite (capable first)** | 12/12 | $0.091 | 15% less | 7/8 | $0.103 | 30% less |
| **Stage (Opus on errors)** | 11/12 | $0.097 | 10% less | 8/8 | $0.145 | 1% less |
| **Opus 5.5 alone** | 11/12 | $0.108 | baseline | 8/8 | $0.147 | baseline |
| Plan/Execute | 12/12 | $0.114 | 6% more | 7/8 | $0.141 | 4% less |
| LLM classifier | 12/12 | $0.142 | 32% more | 8/8 | $0.156 | 6% more |
| Random | 11/12 | $0.176 | 63% more | 7/8 | $0.125 | 15% less |
| Advisor | 9/12 | $0.171 | 58% more | 5/8 | $0.238 | 61% more |

What the study shows:

- **Routing turns cost into a dial.** Between Super VL alone (a quarter of the cost, 5 of 8
  on test) and Opus 5.5 alone (8 of 8) there are routes at every step: 7 of 8 for about 30%
  less, and 8 of 8 at the same cost with 40% of the calls on the cheaper model.
- **On val, three configured routes match or beat Opus 5.5 for less.** Composite (capable
  first) passes 12 of 12 for 15% less; Stage (Opus until clean build) and Stage (Opus on
  errors) match its 11 of 12 for 21% and 10% less.
- **Telling the router what the agent's tools do is what made Stage work.** Stage decides
  from recent tool results, and the agent's shell tool was not in its vocabulary, so the
  default route stayed on Super VL. Three lines of configuration name the tools that
  build, and the route then keeps Opus 5.5 until the build is clean
  ([routing/routes.toml](routing/routes.toml)).
- **Hand over once, on evidence.** The best mixes start on Opus 5.5 and hand over to
  Super VL when the work is going well. Switching back and forth costs more: the model
  taking over has to read the whole history again at full price. Random, which switches
  most, is the most expensive route on val.
- **Super VL alone is the cheapest passing run**, at $0.05 per passed run against $0.13
  for Opus 5.5 alone.

The routes in bold were configured after the others had been measured, using their
results. With one run per task, a difference of one run is within what the same agent
varies by.

### How the eval was built

The eval was created from [ETHOS.md](ETHOS.md) alone, before the first round, by a coding
agent following Eval Author's skills ([loop/START.md](loop/START.md), step 3): the tasks,
their environment, the grader with its pass and its reward, and the three splits. Every
task was accepted only once proven: an empty answer scores 0, the reference solution
scores 1, a second way of building the same part scores 1, and every realistic wrong
model fails at least one check and scores below the reference solution. The wrong models
are the ways to look right while missing what the Ethos asks for:

- **A scripted shape.** The right solid made in Python, alone or wrapped in a body. It
  fails `sketch_tree`.
- **A stack of traced slices.** High IoU from hundreds of thin pads. It fails `compact`.
- **A missing feature.** The part without one of its features. It fails `surface_match`.
- **Dimensions that drive nothing**, and profiles pinned in place. They fail `editable`
  and `sketch_tree`.
- **Features that do not follow their dimensions.** A model whose named dimensions work
  but where a 3% change detaches or buries a feature. It fails `editable`; this check was
  added after the first run of this eval, when passing models showed it.

Then, every round, Eval Author checks the eval against what the loop found
([loop/EVAL-AUTHOR.md](loop/EVAL-AUTHOR.md)): is each new Compass Insight caught by a
check, and do the models that pass every check meet the Ethos when a designer looks at
them? That second question matters most. An optimization finds the cheapest way to pass,
so the eval and the Ethos have to be watched as closely as the agent:

- **Run Eval Author every round**, on the new Insights and on samples of passing models.
- **Look at the passing solutions** against the designer's intent (renders, the feature
  tree, the named dimensions), not only at the failing ones.
- **Update the Ethos when it is missing something**, then have Eval Author turn the change
  into a proven check, and regrade the stored runs.

In this run the per-round check raised three proposals, each a way for a constructed model
to pass that no stored run relied on; they are logged for the next run in
[results/](results/README.md).

## What the loop built

The loop only ever changed the agent folder: system prompt, skills, subagents and
middleware. From the [base agent](agent/agent.yaml) (two sentences, nothing else) to the
[final agent](results/final-agent/):

| Layer | Final agent | Why (round) |
| --- | --- | --- |
| System prompt | What a model is (a PartDesign body from sketches with named dimensions, not a shape made in Python), read the skill first, a few decisive steps: measure, build, check. | The base agent saved scripted shapes or nothing (0) |
| `SKILL.md` | The method: measure the part in its own frame, choose the features from the measurements, build with the helper, check the result. | Runs spent their time on measuring scripts of their own (0) |
| `meshtools.py` | One measuring report in the mesh's own frame, with the four readings failing runs got wrong stated outright. | Measuring in world axes; wrong frame on cavities, revolved outlines out of order (0, 1) |
| `pd.py` | Sketch-driven pads, pockets, revolves and lofts with named dimensions; lengths typed twice are bound to the dimension they repeat; a list of dimensions nothing follows. | FreeCAD API mistakes; features that did not follow a changed dimension (0, 2) |
| Middleware, subagents | none | Candidates with a check-and-repair gate passed more checks but fewer runs on val, and were dropped (1 to 4) |

The agent still decides which features describe the part and writes the code; the tools
take the measuring and the FreeCAD plumbing away.

## Model routing with NeMo Switchyard

The loop improves what surrounds the model. Routing is the second lever, applied to the
finished agent: which calls need an expensive model at all?
[NeMo Switchyard](https://github.com/NVIDIA-NeMo/switchyard) answers it per call. The agent
asks for a route by name instead of a model, and the route's algorithm picks the model
that serves each call. [routing/routes.toml](routing/routes.toml) deploys one route per
strategy over two models on the Helix gateway:

| Tier | Model | List price, input / output per million tokens |
| --- | --- | --- |
| Efficient | Nemotron 3.5 Super VL | $0.15 / $0.50 |
| Capable | Claude Opus 5.5 | $4.00 / $20.00 |

Routes that need a judge use the efficient model for it, so the study has two models only.

Prices are [LiteLLM's list prices](https://models.litellm.ai/), the list Harbor uses
([routing/prices.json](routing/prices.json)); they are not a bill.

The routes are the two single models (`super`, `capable`), a 50/50 `random` control, and
nine Switchyard strategies. Six use Switchyard's defaults: `auto` (Stage), `plan-execute`
(Plan/Execute via Stage), `task` (LLM classifier), `escalation`, `composite` and `advisor`.
Three are configured for this agent, following Switchyard's
[tuning guide](https://github.com/NVIDIA-NeMo/Switchyard/blob/main/docs/tuning/index.md):
`opus-first` (Composite set to open every run on the capable model), `opus-until-clean`
(Stage: the capable model until three clean build steps in a row, then the efficient one)
and `opus-on-errors` (the same, with the capable model back while there are errors).
Switchyard's
[routing algorithms](https://github.com/NVIDIA-NeMo/Switchyard/tree/main/docs/routing_algorithms)
explain each one; the comments in `routes.toml` say how each is set here.

Run every route on val and test with the final agent, one run per task, then price and
plot it:

```bash
switchyard-server --config routing/routes.toml --host 127.0.0.1 --port 4000 \
  --routing-log-file experiments/<study>/routing.jsonl &
uv run --with aiohttp python routing/keepalive.py &
SPLITS="val test" RUNS=1 routing/run.sh results/final-agent experiments/<study> \
  super capable random auto plan-execute task escalation composite advisor \
  opus-first opus-until-clean opus-on-errors
python3 routing/analyze.py experiments/<study>
uv run --with matplotlib python routing/plot.py experiments/<study> val
uv run --with matplotlib python routing/plot.py experiments/<study> test
```

`run.sh` sets `CAD_MODEL_URL`, so the agent calls the router and sends one session ID per
run; `analyze.py` joins each run to its model calls in Switchyard's routing log, prices
input, cached input, cache writes and output separately, and counts a judge's or
advisor's calls as routing overhead; `plot.py` draws runs passed against cost savings
relative to the capable model alone, in the form of Switchyard's
[benchmarks](https://github.com/NVIDIA-NeMo/Switchyard/blob/main/docs/benchmarks.md), and
prints the results table.

**Results** are under [Routing: cost against runs passed](#routing-cost-against-runs-passed),
and [results/routing](results/routing/README.md) has what each route did, why mixing costs
what it does here, and the limits of the study. A run lost to the gateway is VOID and
`run.sh` runs it again, so every route ends with a full set of graded runs.

## Taking this further

The test set says what to do next. To take an agent like this to production:

- **A broader train set.** More families, and real parts from your own designs
  ([Test](#test-new-sizes-and-harder-parts)).
- **More runs per decision.** With 24 val runs, round 2 was decided by one run on parts
  where the same agent varies by more than that; the loop now measures val with three runs
  per task.
- **More checks from the Ethos.** Every principle the eval cannot check is a way to pass
  while getting worse; Eval Author can turn each into a proven check.
- **Your organisation's design knowledge.** The agent here learned from generated parts.
  In practice, give it what your engineers already have: design guidelines and modelling
  standards as skills (how features are ordered, which dimensions are named and how,
  tolerances and conventions), and reference models of previous designs as examples it can
  study for how a feature tree is structured. The same material belongs in the Ethos where
  it states intent, so Compass and Eval Author hold the agent to it.
- **Harness and routing together.** Here the routes are measured on a harness built for
  one model. Running the loop with a route as the agent's model would let it find changes
  that suit the mix, and show whether a cheaper mix can reach the same result.
- **Tune the route further.** The [routing study](results/routing/README.md) hands over on
  clean build steps. A hand-over on the agent's own check of the saved model, a shorter
  reasoning setting for the efficient model, and more runs per task are the next steps.
- **Post-train the model.** Harness engineering changes what surrounds the model: tools,
  knowledge and checks. It cannot make the model reason better over what it sees. The eval
  is built to train on as well: every run has a graded reward between 0 and 1, check by
  check, and the loop leaves the harness and the graded traces (for fine-tuning on passing
  runs, and as a reward for RL).

## Adapt it to your own task

Start from your tool and what your agent is for. Write your `ETHOS.md`, then have a frontier
model solve a few of your tasks (Step 0). Build a small eval with Eval Author: tasks from your
tool's real inputs, split into train, val and test, each check proven. Replace the
CAD-specific pieces ([Bring your own tool](#how-it-runs)) and keep `loop/`. Measure the base
agent (Step 1), then run the loop with [loop/START.md](loop/START.md), one round at a time.

## Prerequisites

- **[uv](https://docs.astral.sh/uv/) 0.10.10 or later** and Python 3.12+.
- **Docker** that can enforce per-container network rules. On macOS, Docker Desktop
  cannot; use [Colima](https://github.com/abiosoft/colima), and keep the example
  under your home folder (Colima mounts only that).
- **A coding agent** for Eval Author's skills and the experiment step. Eval Author
  supports [Claude Code, Codex, Cursor and others](https://github.com/NVIDIA-NeMo/eval-author/blob/main/docs/getting-started.md#install-eval-author-with-npx).
- **An inference provider** with a tool-calling model for the agent (this example uses
  Nemotron 3.5 Super VL) and one with structured output for Compass. For the routing
  study, a second, more expensive model for the agent.
- **A Rust toolchain** (`cargo`), only for the routing study: Switchyard's server is built
  from source.

Install NeMo Helix, Harbor and Compass, then start Helix and Colima:

```bash
uv tool install "nemo-helix[all]==0.11.1"
uv tool install harbor==0.28.0
# Compass 0.3.0 plus one fix; mcp is missing from its dependencies
uv tool install --with mcp "git+https://github.com/NVIDIA-NeMo/nemo-compass@41ef11abc924622b91bbe82ba3590be871f4a467"
nemo setup
colima start --cpu 4 --memory 16
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
```

`nemo setup` starts the services, registers your inference provider and discovers its
models; Studio opens at `http://localhost:8080/studio/`. See the
[Helix setup guide](https://docs.nvidia.com/nemo-helix/documentation/get-started/setup/).
Then tell the tools where Helix is:

```bash
export NHX_BASE_URL=http://localhost:8080                 # from this host
export CAD_HELIX_URL=http://host.docker.internal:8080     # from the containers
```

For the routing study, build Switchyard's server:

```bash
cargo install --locked --git https://github.com/NVIDIA-NeMo/switchyard \
  --rev 6effede0f6725f8a598eb2becbf32f9399c50c1b switchyard-server
```

## Start Here

```bash
cd examples/tools/cae-freecad-agent-optimization
cp .env.example .env          # fill in Compass's model
```

### Step 0: Show the task can be done

Before optimizing a small model for a task, have a frontier model do it. Ask your coding
agent (Claude Code, Codex or another) to solve a few train parts itself in the agent's
container, from the [Ethos](ETHOS.md), the instruction and the mesh alone, with no checks
yet. Have it verify the result with its own measurements and renders. This tells you three
things before you spend any time on the loop:

- **The task is possible.** If a frontier model cannot meet the Ethos, no harness will
  make a smaller one meet it.
- **The eval has examples.** Its final models are positives every check must pass, and its
  failed attempts are realistic negatives (Step 3).
- **The experimenter has a teacher.** A summary of how it worked, with no numbers
  specific to these parts, shows what knowledge and tools the small model lacks (Step 4).

### Step 1: Run the agent and score every run

[agent/agent.yaml](agent/agent.yaml) is the base agent: a two-sentence prompt and no
skills. Run it on train, one run per task, for the evidence, and on val, three runs per
task, as the baseline every candidate is compared with ([loop/eval.sh](loop/eval.sh) builds
the two images, runs Harbor four trials at a time, attaches each run's grade to its trace
and prints a summary; `MODEL` picks another model from `nemo models list --all-pages`):

```bash
loop/eval.sh agent experiments/<run>/round-0/runs train 1
loop/eval.sh agent experiments/<run>/round-0/runs val 3
```

The first build of the images takes a few minutes. Each trial's `verifier/results` lists
the six checks; `agent/outcome.json` has the run's trace ID and how it ended, and
`publish.py scores` has attached the reward, IoU, failed checks and complexity to that
trace, so Compass can see how each run was graded. A run lost to the model gateway is
VOID: Harbor retries it, and it is never counted.

The scores measure what the [Ethos](ETHOS.md) asks for: an IoU of 0.9 or more *from a
native, editable, compact feature tree*, never one without the other
([Ethos guide](https://github.com/NVIDIA/skills/blob/main/skills/ethos-orchestrate/README.md#how-to-use)).

### Step 2: Find the problems with NeMo Compass

[NeMo Compass](https://github.com/NVIDIA-NeMo/nemo-compass) reads a set of traces and
reports recurring problems as **Insights**, each with the traces that show it. It
finds them with [Compass signals](https://github.com/NVIDIA-NeMo/nemo-compass/blob/main/docs/compass-signals.md),
each of which runs only when the traces carry what it needs:

| Signal | What it looks for | Needs |
| --- | --- | --- |
| Ethos divergence | Behavior that breaks the agent's purpose, rules or boundaries | `ETHOS.md` |
| Grader failures | What poorly scored runs have in common | Scores on the traces, from Step 1 |
| Tool issues | Failing, invalid or misused tool calls | Tool spans and schemas, which NeMo Relay records |
| Cost efficiency | Recurring prompt-cache misses after the tool list changes within a session | Model-call usage, timing and tool definitions on the traces |
| User sentiment | Recurring user complaints | User messages and an embedding model (off here) |

Run it over the round's train runs, then publish its Insights to Studio:

```bash
cp -R agent experiments/<run>/round-0/agent   # the agent under study, for Compass to read
loop/compass.sh experiments/<run>/round-0
```

Under the hood, `compass.sh` runs Compass's analyst agent with [analyst.yaml](analyst.yaml)
and, on the command line, the round's time window, agent name and agent folder (Compass
reads Intake, `ETHOS.md` and the agent folder; `--output-path <round>/insights.yml`), and
publishes the Insights to Studio (`publish.py insights`).
From round 1 on, Compass also reads the run's Insights so far (`experiments/<run>/insights.yml`,
with `--existing-insights`): a problem it finds again updates its Insight, with the same
Studio entry and status, and only new problems become new Insights.

![One Compass Insight in NeMo Studio, with its description, suggested fix and the traces that show it](assets/studio-insight.png)

### Step 3: Check the Insights against the eval with NeMo Eval Author

An Insight says what went wrong. To know whether a change fixes it without breaking
something else, you need an **eval**: tasks with checks that grade any version of the
agent the same way. [NeMo Eval Author](https://github.com/NVIDIA-NeMo/eval-author) is a
set of skills that guides a coding agent to build those evals from your agent's code,
its Ethos and its traces:

```bash
npx skills add NVIDIA-NeMo/eval-author --skill '*' --agent <your-coding-agent> --yes
```

The eval here is already built ([How the eval was built](#how-the-eval-was-built)). Each
round, paste [loop/EVAL-AUTHOR.md](loop/EVAL-AUTHOR.md) into your coding agent: Eval Author
(`eval-author-task-create`, proposal mode) decides whether a check catches each new Insight
and reviews a few passing models against the Ethos, since a model that passes every check
can still miss the intent. It writes its decisions to the round's folder and stops for you
on any proposal. If a gap shows, update the Ethos and have Eval Author propose and prove a
new check ([evals/](evals/README.md) has the checks, the proof and how to rerun it).

### Step 4: Change the agent and measure it

Neither Compass nor Eval Author changes the agent. This example does that with a skill
written for it, [cad-experimenter](skills/cad-experimenter/SKILL.md): read the
Insights and their train traces, diagnose, build a candidate agent folder, test it in the
agent's own image, and report. Install it for your coding agent and ask it to run a
round:

```bash
npx skills add ./skills --skill cad-experimenter --agent <your-coding-agent> --yes
```

A candidate is a copy of the agent folder: system prompt, skills (with helper scripts),
subagents or middleware; the Ethos's Change Scope says what may change. Measure it on val,
three runs per task, and compare it with the agent under study on val:

```bash
loop/eval.sh experiments/<run>/round-0/candidates/<name>/agent experiments/<run>/round-0/candidates/<name>/runs val 3
python3 loop/summary.py experiments/<run>/round-0/candidates/<name>/runs/val experiments/<run>/round-0/runs/val
```

`summary.py` prints KEEP or DROP by the [keep rule](#how-the-agent-got-there), or stops with
INCOMPLETE or NO DECISION while VOID or missing runs leave a job short (re-run them first). Copy the winner over
the round's agent, mark the Insights it fixed as resolved in Studio, and start the next
round at Step 1.

### Run the loop yourself

Steps 1 to 4 are one round. To run the loop, have your coding agent repeat them, one
round at a time:

1. **Fix the rules before the first round:** the Ethos, the number of rounds, the runs per
   task on train and val, the run limit and the keep rule. Changed mid-run, they make
   rounds impossible to compare.
2. **Each round:** run the agent under study on train (Step 1), wait for Compass (Step 2)
   before building candidates, have Eval Author check every Insight against the eval
   (Step 3), then build the candidates from train alone and measure them on val (Step 4).
3. **When Eval Author adds or fixes a check,** prove it as above and regrade the stored
   runs instead of running them again, then decide on the new grades:
   `PYTHONPATH=harness harbor jobs regrade <round>/runs/<split> -p evals/<split> --jobs-dir <round>/runs --job-name <split>-regraded`,
   then compare and diagnose from `<split>-regraded`.
4. **Stop** at the round budget, or after two rounds in a row with no kept candidate.
   Then read test once: the final agent and the base agent, five runs per task.

To have your coding agent run all of it, from creating the eval to the test and a report,
paste [loop/START.md](loop/START.md) into a fresh session in this folder. It stops for you
at each Eval Author checkpoint and once before the first round.

### Try the final agent

[chat/](chat/README.md) runs any agent folder in the browser, built exactly as the eval
builds it: upload a mesh, ask the agent to rebuild it, watch its steps, compare its model
with the mesh in 3D, and download `model.FCStd`.

```bash
docker build -t cad-env -f harness/Dockerfile harness   # once: the agent's image
chat/chat.sh          # the final agent; open http://localhost:8765
```

![The chat with the final agent rebuilding a mesh: its steps, then the saved model beside the mesh with its feature tree and named dimensions](assets/chat.gif)

## Environment variables

Compass reads its model from `.env` ([.env.example](.env.example)). Everything else is
read from your shell:

| Variable | Default | What it does |
| --- | --- | --- |
| `NHX_BASE_URL` | `http://localhost:8080` | Helix as this host reaches it, for `publish.py` and Compass. |
| `CAD_HELIX_URL` | `http://host.docker.internal:8080` | Helix as the containers reach it: the model gateway and Intake. |
| `NHX_WORKSPACE` | `default` | The Helix workspace, for both. |
| `DOCKER_HOST` | Docker's default | The Colima socket on macOS. |
| `CAD_AGENT_TIMEOUT` | `600` | The run limit in seconds, set in each task's `task.toml`. |
| `MODEL` | `nvidia-nvidia-nemotron-3-5-super-vl` | The agent's model, for `loop/eval.sh`: a model on the Helix gateway, or a route of `routing/routes.toml` when `CAD_MODEL_URL` is set. |
| `CAD_MODEL_URL` | unset | The models' endpoint as the containers reach it, if not the Helix gateway: the Switchyard relay (`routing/run.sh` sets it). |
| `CAD_SLOTS` | `4` | Trials `loop/eval.sh` runs at once (3 GiB each). |

The run limit and the memory cap live in each task's
[task.toml](evals/train/train-prismatic-01/task.toml). Keep credentials in Helix
(`nemo setup`) or `.env`, never in `agent.yaml`.

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| `harbor run` stops at a prompt about environment variables | The tasks read `CAD_HELIX_URL` and `NHX_WORKSPACE` from your shell. | Pass `-y` (`loop/eval.sh` does). |
| The verifier or agent container fails to start | Docker Desktop on macOS cannot enforce Harbor's network rules. | Use Colima, with the example under your home folder. |
| Every run fails to reach the model | The container cannot resolve or reach `CAD_HELIX_URL`, or the provider no longer serves the model. | Check Helix's port and call the model once through the gateway; on native Linux, map `host.docker.internal` to the host gateway. For Helix on another host, also change `allowed_hosts` in each `task.toml`. |
| `publish.py scores` skips a trial | Its trace never reached Intake (the run was killed before NeMo Relay sent it). | Rerun the trial. |
| `publish.py scores` prints `skipped: void` | The run was lost to the model gateway or the infrastructure, not to the agent; it is not graded on its trace. | Rerun the trial (`--max-retries` already retries a lost gateway once or twice). |
| Compass finds no traces | Its query filters on the agent's name, which comes from `agent.yaml`. | Run it with `loop/compass.sh`, which sets the name and time window from the round. |
| A trial is killed by memory | FreeCAD's full shape check on a model with thousands of faces needs several GB. | That is the 3 GiB cap working; such a model fails `compact` anyway. |
| Behind Switchyard, calls on `escalation` or `advisor` are cut after about 15 s | Those routes hold a turn back while it is judged, and Harbor's egress proxy closes a silent connection. | Run `routing/keepalive.py` and point `CAD_MODEL_URL` at it (`routing/run.sh` does). |

## Known limitations

- **It is measured on the four families it was trained on**, at new sizes and in harder
  variants ([Test](#test-new-sizes-and-harder-parts)).
- **Hard parts run out of time.** On the harder parts the first build comes at about 470
  of 600 seconds, after long model turns spent on measuring scripts of the agent's own;
  7 of 40 test runs were stopped by the limit.
- **Keep decisions on 24 val runs are noisy.** Round 2 dropped a candidate that was one run
  behind and ahead on checks. The loop now uses three runs per val task; test,
  read once, is the number to quote.
- **A run can end on an empty model answer.** Two of 24 train runs of the final agent ended
  on an answer with reasoning only. They count as failed runs.
- **`editable` is not fully deterministic.** A model with a profile sketch that is not fully
  constrained does not always get the same result, because FreeCAD's solver places the free
  geometry differently between recomputes.
- **The void rule assumes the agent's model speed.** A run stopped by the limit is VOID when
  its model calls took far longer than their tokens take to write at 200 tokens per second.
  Behind a router the rule is off, since a slower model is not a stall.
- **The agent's report can overstate.** The saved file is what is graded.
- **The eval's network rule is per host.** The agent's container can reach any port on
  the Helix host, not only Helix.
- **Routing costs are list prices.** They price the tokens Switchyard logged with LiteLLM's
  list; your provider's bill may differ.
- **The routing study is small.** One run per task on 20 tasks; three routes were
  configured after the others had been measured.
- **Helix deployments cannot run this agent.** Helix's Deep Agents adapter gives the agent
  a virtual file system and no shell, so the agent runs in the task container and Helix
  provides the model, traces and analysis.

## Verification

**Evidence level:** local/static for the tests below; the results above are from live
runs.

```bash
uv run --python 3.13 --with-requirements requirements.txt python -m unittest discover -s tests
```

**Expected result:**

```text
Ran 28 tests

OK
```

**This verifies:** how `publish.py` reads trace IDs and grades, the keep rule in
`loop/summary.py`, and that every task of the eval is in a split with a family, has its
instruction, tests, solution and run limit, and that the grader's check list is the six
checks, without credentials, services or Docker.

**This does not verify:** the live path. For that, rerun the proof in
[evals/](evals/README.md#rerun) (an empty answer 0 and the reference solution 1 on every
task), then Step 1: trials that each report six checks, and their traces in Intake with
`reward` and `iou` attached.

## Teardown

```bash
nemo services stop
colima stop
```

`experiments/` is git-ignored; delete it freely. Harbor removes each trial's containers;
`docker image prune` removes the task images.

## Provenance and license

Contributed by NVIDIA under the repository's [Apache-2.0 license](../../../LICENSE).
The eval (tasks, generator, grader and its proof) was authored with NeMo Eval Author from
the Ethos; the two parts in `parts/` were modelled by hand; the `cad-experimenter` skill was
written for this example. NeMo Helix, NeMo Relay, NeMo Compass, NeMo Eval Author, NeMo
Switchyard, Harbor, Deep Agents and FreeCAD are installed by the reader (FreeCAD from
conda-forge inside the task images) and not vendored here.
