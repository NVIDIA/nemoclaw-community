<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Results: Nemotron 3.5 Super VL, round by round

The outcome of the optimization run. The agent runs on **Nemotron 3.5 Super VL**, one container
per run with headless FreeCAD 1.1.3 and a shell, 10 minutes and 3 GiB per run. Each round:

- **Train** (12 tasks, one run each): the agent under study runs, NeMo Compass reads those
  traces, and NeMo Eval Author checks each Insight against the eval
  ([insights/](insights/README.md)).
- **Candidates:** two candidates are built from train alone
  ([cad-experimenter](../skills/cad-experimenter/SKILL.md)), each in a different area
  (knowledge, verification, process).
- **Val** (12 tasks, two runs each): a candidate is kept if it passes more runs than the
  agent under study, or as many runs and more checks with no check passing fewer times.
  When both candidates meet the rule, the one with more val passes goes forward.
- **Test** (8 tasks, five runs each) was read once, at the end.

Three rounds (0 to 2), each of which kept one candidate.

| File | Content |
| --- | --- |
| [final-agent/](final-agent/) | The final agent, `cad-r3a`: the base prompt plus five sentences, and one skill, `mesh-to-partdesign`. Described in the [README](../README.md#how-the-agent-got-there). |
| [insights/](insights/README.md) | Every Compass Insight, whether the eval caught it, and what resolved it. |
| [rounds.json](rounds.json) | Every agent's results on train, val and test. [charts.py](charts.py) draws the charts below from it. |

## The kept agent of each round

![Runs passing all six checks, checks passed and mean IoU of the base agent and each kept agent, on val](../assets/rounds-val.png)

![The same on train](../assets/rounds-train.png)

![Median tokens per run, on val](../assets/tokens-val.png)

![Median tokens per run, on train](../assets/tokens-train.png)

Mean IoU covers the runs that saved a valid solid; a run with none has no IoU.

## Every candidate

Every candidate, by the round that measured it. *Where it changed* is the layer and files
of the agent folder it edited (no candidate used a subagent). *Train* is one run per task,
*val* two.

| Round | Agent | Area | Change to the agent under study | Where it changed | Train passed | Val passed | Val checks | Decision |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| start | `cad-r0` | base agent | a two-sentence prompt, no skills | `agent.yaml` | 0/12 | 0/24 | 21/144 | base agent: no run has a sketch tree |
| 0 | `cad-r1a` | knowledge | skill `mesh-to-partdesign`: a measuring report in the mesh's own frame, a build helper for sketch-driven PartDesign features, FreeCAD API pitfalls | prompt (five sentences); new skill `mesh-to-partdesign` (`SKILL.md`, `meshtools.py`, `pd.py`) | 6/12 | 13/24 | 108/144 | **kept**: 13 val runs against 0 |
| 0 | `cad-r1b` | verification | skill `verify-model`: one command that checks the saved file (document, sketches, fit to the mesh, edit test) | prompt (five lines); new skill `verify-model` | 0/12 | 1/24 | 25/144 | dropped: fewer passes than `cad-r1a` |
| 1 | `cad-r2a` | knowledge | four readings the failing runs got wrong, stated in the measuring report: frame along the cavity opening, revolved outline in drawing order, slanted flat faces, a circle with a notch or tab | skill: `SKILL.md`, `meshtools.py` | 7/12 | 17/24 | 111/144 | **kept**: 17 val runs against 13 |
| 1 | `cad-r2b` | verification | a shorter check printing tree, solid, fit, surface, edit and a result; run after every save, at most two repairs | prompt (eight lines); new skill `verify-model` | 8/12 | 15/24 | 119/144 | dropped: meets the rule, fewer passes than `cad-r2a` |
| 2 | `cad-r3a` | knowledge | the build helper ties lengths to named dimensions: pad and pocket take an expression, `pd.save` binds every typed number that repeats a named length | skill: `SKILL.md`, `pd.py` | 7/12 | 20/24 | 129/144 | **kept: the final agent**: 20 val runs against 17 |
| 2 | `cad-r3b` | verification and process | hand-over gate: the check with a 3% edit test, the best checked save kept, an empty final turn sent back | prompt (eight lines); new skill `verify-model`; new middleware (`middleware.py`); skill: `SKILL.md` | 10/12 | 19/24 | 134/144 | dropped: meets the rule, one pass fewer than `cad-r3a` |

## Every agent the loop measured

*Val reward* is the mean reward per val run (1 only on a pass). *Val IoU* is the mean over
the val runs that saved a valid solid, with their number in brackets. *Tokens* is the
median per val run, input plus output, from the traces. *At the limit* counts val runs
stopped by the 600 s limit.

| Round | Agent | Decision | Train passed | Train checks | Val passed | Val checks | Val reward | Val IoU | Val tokens / run | At the limit |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| start | `cad-r0` | base agent | 0/12 | 12/72 | 0/24 | 21/144 | 0.09 | 0.58 (11) | 1.01 M | 0 |
| 0 | `cad-r1a` | **kept** | 6/12 | 48/72 | 13/24 | 108/144 | 0.78 | 0.91 (20) | 0.19 M | 1 |
| 0 | `cad-r1b` | dropped | 0/12 | 3/72 | 1/24 | 25/144 | 0.17 | 0.37 (8) | 1.81 M | 6 |
| 1 | `cad-r2a` | **kept** | 7/12 | 56/72 | 17/24 | 111/144 | 0.77 | 0.97 (19) | 0.16 M | 2 |
| 1 | `cad-r2b` | dropped | 8/12 | 57/72 | 15/24 | 119/144 | 0.83 | 0.93 (22) | 0.29 M | 2 |
| 2 | `cad-r3a` | **kept: the final agent** | 7/12 | 53/72 | 20/24 | 129/144 | 0.91 | 0.99 (22) | 0.24 M | 1 |
| 2 | `cad-r3b` | dropped | 10/12 | 68/72 | 19/24 | 134/144 | 0.95 | 0.96 (24) | 0.16 M | 3 |

**How firm the last decision is.** The hand-over gate (`cad-r3b`) was dropped by one val
run, 19 of 24 against 20, with more checks than `cad-r3a` (134 against 129) and 10 of 12 on
train against 7. That margin is inside the noise of two runs per task. The keep rule was
applied as written; whether the gate is an improvement is not settled by this run.

## The final agent on every split

Runs passing all six checks, and runs passing each check:

| Split | Agent | Passed | Checks | Mean reward | `valid` | `sketch_tree` | `editable` | `compact` | `surface_match` | `iou` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Train (12 runs) | base | 0/12 | 12/72 | 0.13 | 8/12 | 0/12 | 0/12 | 0/12 | 2/12 | 2/12 |
| Train (12 runs) | final | **7/12** | 53/72 (74%) | 0.77 | 10/12 | 10/12 | 9/12 | 10/12 | 7/12 | 7/12 |
| Val (24 runs) | base | 0/24 | 21/144 | 0.09 | 11/24 | 0/24 | 0/24 | 0/24 | 5/24 | 5/24 |
| Val (24 runs) | final | **20/24** | 129/144 (90%) | 0.91 | 22/24 | 22/24 | 22/24 | 22/24 | 20/24 | 21/24 |
| Test (40 runs) | base | 0/40 | 44/240 | 0.12 | 24/40 | 0/40 | 0/40 | 0/40 | 10/40 | 10/40 |
| Test (40 runs) | final | **22/40** | 170/240 (71%) | 0.71 | 30/40 | 30/40 | 27/40 | 30/40 | 24/40 | 29/40 |

Runs passing all six checks, by part family:

| Split | Agent | Lofted | Prismatic | Revolved | Shell |
| --- | --- | --- | --- | --- | --- |
| Train | final | 2/3 | 2/3 | 2/3 | 1/3 |
| Val | final | 6/6 | 5/6 | 5/6 | 4/6 |
| Test | base | 0/10 | 0/10 | 0/10 | 0/10 |
| Test | final | 9/10 | 6/10 | 2/10 | 5/10 |

- **Train** is the final agent's measurement in round 2 (7 of 12).
- **Val:** the four failed runs are on the harder prismatic, revolved and shell parts,
  which pass 2 of their 6 runs. Every other val run passes.
- **Test** holds what train and val do not: the harder variant of each family from a third
  seed, and two size classes outside the train range.
- **What transfers:** the trained families at new sizes (16 of 20 runs), and the harder
  lofted part (5 of 5).
- **Where test runs fail:** 7 of the final agent's 40 test runs were stopped by the limit
  (base agent: 1), and 10 have no valid solid. The base agent saves a valid solid in
  24 of 40 runs but never one with a sketch tree.
- **Tokens per test run:** median 0.33 M for the final agent against 1.07 M for the
  base agent (mean 0.56 M against 1.60 M).

## Eval Author proposals

Each round, Eval Author checked the round's Insights against the eval and a sample of
passing models against the Ethos. It made three proposals. The owner decided each: logged
for the next run, the eval left as proven, no stored run regraded.

| Proposal | Evidence | Stored models affected | Status |
| --- | --- | --- | --- |
| `valid` counts every visible top-level shape | a constructed model with a stray wire passes | none | logged for the next run |
| `compact` fails a surface entered in pieces | a constructed taper in four sampled intervals passes | none | logged for the next run |
| `editable` fails a 3% change that opens or closes a hole | a stored run at reward 1 whose four through holes turn blind | two passing runs of `cad-r2a` (one train, one val) | logged for the next run |

## Model routing

The final agent's model calls routed between Nemotron 3.5 Super VL and Claude Opus 5.5 with
NeMo Switchyard ([routing/](../routing/)), twelve routes on val and test:
[routing/](routing/README.md) has the charts, the tables and what the routes did.

## What we learned

- **One skill carried the run.** Every kept change is in the knowledge area: what the agent
  is told about the mesh and a helper that builds the feature tree. The base agent saves a
  solid in about half its runs and never a sketch tree; 22 of 24 val runs of the final agent
  have one.
- **Tokens fell by about four fifths.** The measuring tool prints what the base agent
  worked out in its own reasoning: median 1.01 M tokens per val run for the base agent,
  0.24 M for the final agent.
- **The remaining failures are the hard parts and time.** The first build of a hard part
  comes late in the 600 s, after long model turns spent writing measuring scripts.
- **Verification did not win a round.** In rounds 1 and 2 the verification candidate passed
  more checks and more train runs than the knowledge candidate, and fewer val runs.
- **Two runs per val task are too few** to decide a one-run difference.

## Regenerate

From the example root, with NeMo Helix running (tokens are read from each run's trace):

```bash
python3 results/collect.py experiments/<run>    # writes results/rounds.json
uv run --with plotly==7.1.0 --with kaleido==1.5.0 python results/charts.py   # writes assets/rounds-*.png, tokens-*.png
```

`collect.py` reads `experiments/<run>/results.spec.json`, which you write: the agents the run
measured, in order, with the folder of each one's Harbor jobs (paths from `experiments/<run>`).
A minimal one, for a base agent and one kept candidate:

```json
{
 "model": "nvidia-nvidia-nemotron-3-5-super-vl",
 "splits": {"train": "12 tasks, 1 run each", "val": "12 tasks, 2 runs each"},
 "test_note": "Read once at the end: 8 tasks, 5 runs each.",
 "agents": [
  {"round": 0, "name": "cad-r0", "status": "base", "runs": "round-0/runs"},
  {"round": 0, "name": "cad-r1a", "status": "kept", "change": "measure and build skill",
   "runs": "round-0/candidates/r1a/runs"}
 ],
 "test": {"base": "test/base/test", "final": "test/final/test"}
}
```

Each `runs` folder holds one Harbor job per split named in `splits` (`runs/train`, `runs/val`).
