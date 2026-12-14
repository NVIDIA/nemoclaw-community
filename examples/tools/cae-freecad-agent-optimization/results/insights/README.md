<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Compass Insights trail

Each round, NeMo Compass read the train traces of the agent under study (12 runs, one per
task) against the Ethos and the grader's results, and wrote **Insights**: what went wrong,
in which runs, and what to change. From round 1 on it was given the Insights so far, so a
problem found again adds evidence to its Insight and only a new problem becomes a new one.
NeMo Eval Author then checked each Insight created or updated that round against the eval
([loop/EVAL-AUTHOR.md](../../loop/EVAL-AUTHOR.md)). The experimenters read the same train
traces and Insights, never val, and built the next candidates.

The files here are Compass's output after each round, unchanged. Each file holds every
Insight so far, so `round-4.yml` holds all 38.

How to read one Insight:

- `name` and `description`: the finding, and Compass's suggested fix.
- `evidence`: the traces (`trace_id`) and the steps in them (`span_id`) that show it.
- `confidence` and `severity`: how sure Compass is, and how much it costs the run.
- `id`: its entry in NeMo Studio.

How to read the tables:

- **This round:** the Insight is new, or this round's traces added evidence to it.
- **Eval review:** Eval Author's decision that round. *Caught* names the check that fails
  the saved model. *Outside the eval* means the Insight is about the trajectory or the
  agent's report, which the Ethos says earn nothing: the eval grades the saved model alone.
  *Gap, in part* means a model could show the problem and still pass.
- **Outcome:** an Insight counts as resolved when no later round's train traces add
  evidence to it. The change named is the kept candidate after which it stopped. "Not seen
  after" means no mechanism was verified.

| | Insights |
| --- | --- |
| Written over the five rounds | 38 (20, 29, 32, 36 and 38 after each round) |
| Resolved by a kept change | 21 |
| Open in the final agent | 17 |
| Gaps Eval Author found in the eval | 3, each with a proposal ([results](../README.md#eval-author-proposals)) |

## Round by round

### Round 0

Agent under study: the base agent `cad-r0`. File: [round-0.yml](round-0.yml), 20 Insights.

| Insight | Severity | This round | Eval review | Outcome |
| --- | --- | --- | --- | --- |
| The saved model lacks a sketch tree that a designer can edit | high | new | Caught: `sketch_tree` | Resolved, last seen round 0: `cad-r1a`: build helper `pd.py` |
| The build writes model.FCStd even when the result feature contains no usable solid | high | new | Caught: `valid` | Resolved, last seen round 0: `cad-r1a`: `pd.save` checks the solid |
| Parameter regeneration is claimed without a successful edit of the saved model | high | new | Caught: `sketch_tree`, and `editable` behind it | Open, last seen round 3: outside the eval (report wording) |
| Solid profiles omit through-openings present in the mesh | high | new | Caught: `surface_match` (and `iou` when the opening is large) | Resolved, last seen round 2: not seen after `cad-r3a`; no change aimed at it |
| Outer bounds are used to size features they do not measure | high | new | Caught: `iou`, `surface_match` | Resolved, last seen round 0: `cad-r1a`: measuring report |
| Checking one object misses saved documents that fail solid validation | high | new | Caught: `valid` | Resolved, last seen round 0: `cad-r1a`: `pd.save` checks every Body |
| The reconstruction is saved in a local frame instead of the reference pose | high | new | Caught: `iou`, `surface_match` | Resolved, last seen round 0: `cad-r1a`: measured frame used by the build helper |
| World-Y slices turn a straight ringed part into a bent loft | high | new | Caught: `iou`, `surface_match` | Resolved, last seen round 0: `cad-r1a`: the report measures in the part's own frame |
| Bounds and volume are reported as verification even when overlap is poor | high | new | Caught: `iou` | Open, last seen round 3: the gate's fit line covers it (dropped) |
| A reference-volume check would catch large errors before delivery | high | new | Caught: `iou` | Resolved, last seen round 0: `cad-r1a`: `pd.save` prints the volume |
| Mesh analysis ends without a first model build | high | new | Caught: all (no file) | Open, last seen round 4: hard parts. Aimed at by `cad-r5b` (dropped) |
| After a build fails, the replacement script is left untested | high | new | Outside the eval | Resolved, last seen round 2: not seen under that name after `cad-r3a`; see "build script but no saved model" below |
| Save tests write dummy documents to the deliverable path | high | new | Caught: `sketch_tree`, `iou`, `surface_match` | Resolved, last seen round 0: not seen after `cad-r1a` |
| Mesh triangles become individual CAD faces | medium | new | Caught: `sketch_tree`; `compact` behind it | Resolved, last seen round 0: not seen after `cad-r1a` |
| Feature fitting starts without a verdict on reference-mesh solidity | medium | new | Outside the eval | Resolved, last seen round 0: `cad-r1a`: report states it |
| Reload verification reads the cached shape without recomputing | medium | new | Caught: `valid` | Resolved, last seen round 0: not seen after `cad-r1a` |
| Cut operands remain in the saved document without a visibility check | medium | new | Gap, in part: `valid` for solids and meshes; nothing for the rest | Resolved, last seen round 0: `cad-r1a`: one Body |
| ViewObject assignments interrupt headless model builds | medium | new | Outside the eval | Resolved, last seen round 0: `cad-r1a`: skill text |
| Saved-model verification starts in Python without FreeCAD bindings | medium | new | Outside the eval | Open, last seen round 4: costs a call |
| Readback scripts call a nonexistent Document.close() method | medium | new | Outside the eval | Resolved, last seen round 0: `cad-r1a`: skill text |

### Round 1

Agent under study: `cad-r1a`. File: [round-1.yml](round-1.yml), 29 Insights (9 new).

| Insight | Severity | This round | Eval review | Outcome |
| --- | --- | --- | --- | --- |
| A non-single-solid result does not stop the next modeling step | high | new | Caught: `valid` | Resolved, last seen round 1: not seen after `cad-r2a` |
| The feature tree omits changes of outline at measured intermediate heights | high | new | Caught: `surface_match` (and `iou` on `revolved-02`) | Open, last seen round 3: open on hard parts |
| Mating features use independent dimensions for the same height | high | new | Caught: `editable` | Resolved, last seen round 2: `cad-r3a` (one passing model in round 3 still had it) |
| Unresolved FreeCAD expressions invalidate dependent features | high | new | Caught: `valid` | Open, last seen round 3: repaired within the run when seen |
| Sample points become separate sketch dimensions on simple curves | medium | new | Gap, in part: `compact` for long loops; nothing for a short run of pieces | Resolved, last seen round 1: `cad-r2a`: slanted faces and outlines read as lines |
| Edit verification describes a clean solid without checking the edited shape | medium | new | Outside the eval | Open, last seen round 4: outside the eval |
| Completion reports list sketch dimensions the model does not expose | medium | new | Outside the eval | Open, last seen round 4: outside the eval |
| Constraint lookup uses ID or Index attributes that FreeCAD does not expose | medium | new | Outside the eval | Resolved, last seen round 1: `cad-r2a`: API facts in the skill |
| Close bounding boxes are reported as exact matches | low | new | Outside the eval | Open, last seen round 4: outside the eval |
| Mesh analysis ends without a first model build | high | more evidence | Caught: all (no file) | Open, last seen round 4: hard parts. Aimed at by `cad-r5b` (dropped) |
| Bounds and volume are reported as verification even when overlap is poor | high | more evidence | Caught: `iou`, `surface_match` | Open, last seen round 3: the gate's fit line covers it (dropped) |

### Round 2

Agent under study: `cad-r2a`. File: [round-2.yml](round-2.yml), 32 Insights (3 new).

| Insight | Severity | This round | Eval review | Outcome |
| --- | --- | --- | --- | --- |
| Named sketch heights do not set the lengths of their pads | high | new | Caught: `editable` | Resolved, last seen round 2: `cad-r3a`: automatic binding in `pd.save` |
| Reports guarantee every named edit after testing only one dimension | medium | new | Outside the eval | Open, last seen round 4: outside the eval |
| Volume calculations in the handoff disagree with the formulas shown | low | new | Outside the eval | Open, last seen round 4: outside the eval |
| After a build fails, the replacement script is left untested | high | more evidence | Outside the eval | Resolved, last seen round 2: not seen under that name after `cad-r3a`; see "build script but no saved model" below |
| Mesh analysis ends without a first model build | high | more evidence | Caught: all (no file) | Open, last seen round 4: hard parts. Aimed at by `cad-r5b` (dropped) |
| Mating features use independent dimensions for the same height | high | more evidence | Gap, in part: `editable` when the edit detaches a feature; nothing when it only closes a hole or leaves a step | Resolved, last seen round 2: `cad-r3a` (one passing model in round 3 still had it) |
| Solid profiles omit through-openings present in the mesh | high | more evidence | Caught: `surface_match` | Resolved, last seen round 2: not seen after `cad-r3a`; no change aimed at it |
| Edit verification describes a clean solid without checking the edited shape | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Saved-model verification starts in Python without FreeCAD bindings | medium | more evidence | Outside the eval | Open, last seen round 4: costs a call |
| Close bounding boxes are reported as exact matches | low | more evidence | Outside the eval | Open, last seen round 4: outside the eval |

### Round 3

Agent under study: `cad-r3a`. File: [round-3.yml](round-3.yml), 36 Insights (4 new).

| Insight | Severity | This round | Eval review | Outcome |
| --- | --- | --- | --- | --- |
| A model can be reported as verified without passing the full shape check | high | new | Caught: `valid` | Open, last seen round 4: the gate's check covers it (dropped) |
| After finding a volume discrepancy, mesh probes continue without a corrected build or handoff | high | new | Caught: `surface_match`, `iou` | Open, last seen round 3 |
| Complete build scripts overwrite one another before FreeCAD runs them | medium | new | Outside the eval | Open, last seen round 4: aimed at by `cad-r5b` (dropped) |
| The agent requests another page after read_file reports the end of a skill | low | new | Outside the eval | Open, last seen round 4: costs a call |
| Bounds and volume are reported as verification even when overlap is poor | high | more evidence | Caught: `iou`, `surface_match` | Open, last seen round 3: the gate's fit line covers it (dropped) |
| The feature tree omits changes of outline at measured intermediate heights | high | more evidence | Caught: `surface_match`, `iou` | Open, last seen round 3: open on hard parts |
| Mesh analysis ends without a first model build | high | more evidence | Caught: all (no file) | Open, last seen round 4: hard parts. Aimed at by `cad-r5b` (dropped) |
| Parameter regeneration is claimed without a successful edit of the saved model | high | more evidence | Outside the eval | Open, last seen round 3: outside the eval (report wording) |
| Unresolved FreeCAD expressions invalidate dependent features | high | more evidence | Caught: `valid` | Open, last seen round 3: repaired within the run when seen |
| Completion reports list sketch dimensions the model does not expose | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Reports guarantee every named edit after testing only one dimension | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Edit verification describes a clean solid without checking the edited shape | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Saved-model verification starts in Python without FreeCAD bindings | medium | more evidence | Outside the eval | Open, last seen round 4: costs a call |
| Close bounding boxes are reported as exact matches | low | more evidence | Outside the eval | Open, last seen round 4: outside the eval |

### Round 4

Agent under study: `cad-r3a`, unchanged, on a fresh train draw. File: [round-4.yml](round-4.yml), 38 Insights (2 new).

| Insight | Severity | This round | Eval review | Outcome |
| --- | --- | --- | --- | --- |
| Runs end with a FreeCAD build script but no saved model | high | new | Caught: all (no file) | Open, last seen round 4: includes runs ending on an empty model answer. Aimed at by the gate (dropped) |
| Checking model.FCStd with the directory-listing tool takes an extra call | low | new | Outside the eval | Open, last seen round 4: costs a call |
| A model can be reported as verified without passing the full shape check | high | more evidence | Caught: `valid` | Open, last seen round 4: the gate's check covers it (dropped) |
| Mesh analysis ends without a first model build | high | more evidence | Caught: all (no file) | Open, last seen round 4: hard parts. Aimed at by `cad-r5b` (dropped) |
| Completion reports list sketch dimensions the model does not expose | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Reports guarantee every named edit after testing only one dimension | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Edit verification describes a clean solid without checking the edited shape | medium | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Complete build scripts overwrite one another before FreeCAD runs them | medium | more evidence | Outside the eval | Open, last seen round 4: aimed at by `cad-r5b` (dropped) |
| Saved-model verification starts in Python without FreeCAD bindings | medium | more evidence | Outside the eval | Open, last seen round 4: costs a call |
| Close bounding boxes are reported as exact matches | low | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| Volume calculations in the handoff disagree with the formulas shown | low | more evidence | Outside the eval | Open, last seen round 4: outside the eval |
| The agent requests another page after read_file reports the end of a skill | low | more evidence | Outside the eval | Open, last seen round 4: costs a call |

## Key chains

- **No editable model at all** (round 0) → caught by `sketch_tree` and `valid` → the skill
  `mesh-to-partdesign` with its build helper `pd.py` (`cad-r1a`, kept) → not seen again.
- **The wrong frame and the wrong sizes** (round 0) → caught by `iou` and `surface_match` →
  the measuring report in the part's own frame (`cad-r1a`), then four readings the failing
  runs got wrong (`cad-r2a`, kept) → not seen again on the easy and medium parts.
- **Lengths that do not follow their dimensions** (rounds 1 and 2) → caught by `editable`,
  with one gap (a 3% change that closes a hole) → the build helper binds typed lengths to
  named dimensions (`cad-r3a`, kept) → last seen in round 2.
- **Hard parts end without a first build** (every round) → caught: no file fails every
  check → aimed at by the hand-over gate and the staged build (`cad-r3b`, `cad-r4b`,
  `cad-r5b`, each dropped by one val run) → open in the final agent.
- **The report claims more than was checked** (rounds 0 to 4) → outside the eval, which
  grades the saved model alone → open; the gate's check would cover part of it.
