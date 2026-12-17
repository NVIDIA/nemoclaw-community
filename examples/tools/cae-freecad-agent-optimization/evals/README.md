<!-- markdownlint-disable MD013 -->
<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->
<!-- markdownlint-enable MD013 -->

# The eval

32 [Harbor](https://github.com/harbor-framework/harbor) tasks that grade the CAD agent against
[ETHOS.md](../ETHOS.md): 12 in `train/`, 12 in `val/` and 8 in `test/`. Four further proven
tasks are kept in `extra/`, outside the splits. Each task is one part. The
tasks, the grader and the splits were created from the Ethos with
[NeMo Eval Author](https://github.com/NVIDIA-NeMo/eval-author), and every task was proven before it
was accepted ([Proof](#proof)).

| Folder | What it holds |
| --- | --- |
| `train/`, `val/`, `test/` | One folder per task, each with its own `README.md`. |
| [splits.json](splits.json) | The family of every task, read by `loop/summary.py`. |
| [verifier/](verifier/) | The grader all tasks share: `check.py`, `grade.sh` and the `cad-verifier` image. |
| [generator/](generator/) | What made the tasks: the part generator (`gen.py`), the task builder (`build.py`, from `suite.json`) and the proof script (`prove.py`). |

## A task

Every task has the same instruction ([instruction.md](train/train-prismatic-01/instruction.md)):

> Reconstruct the part in /app/reference.obj as a parametric FreeCAD model. Build it in a new
> document named Model and save it as /app/model.FCStd.

| Part of a task | What it is |
| --- | --- |
| `environment/` | The agent's image, `cad-env` ([harness/Dockerfile](../harness/Dockerfile)), plus the task's mesh, unpacked as `/app/reference.obj`. `/app` holds nothing else. |
| `tests/` | The grader's image, `cad-verifier`, plus the grader's own copy of the mesh and `expected.json`: the face, feature and sketch-geometry counts of the reference solution. |
| `solution/` | The reference solution, `reference-solution.FCStd`, and `solve.sh`, which copies it to `/app/model.FCStd`. |
| `task.toml` | The limits and the network rules. |

The limits in `task.toml`:

- **Time.** The harness stops the agent after `CAD_AGENT_TIMEOUT` seconds, 600 in every task. Harbor's
  own limit, 660 s, is the backstop.
- **Memory.** 3 GiB for the agent's container and for the grader's.
- **Network.** The agent's container reaches only `host.docker.internal` (NeMo Helix). The grader runs
  in a separate container with no network and sees only the saved model.

The mesh is in millimetres. A generated part is moved off the origin and rotated, by quarter turns or
freely, and meshed at a resolution the generator draws; each task's `README.md` says which.

## The six checks

The grader ([verifier/check.py](verifier/check.py)) reads `/app/model.FCStd` alone. It is
deterministic: no model, no network, no randomness.

| Check | Passes when | Weight |
| --- | --- | --- |
| `valid` | The file opens, a full recompute after reopening leaves no object in error, and exactly one visible top-level object shows a solid, which is one valid solid with no self-intersection. | 0.20 |
| `sketch_tree` | That object is a PartDesign body whose features are sketch-based (pad, pocket, revolution, groove, loft, pipe, helix, hole) or reshape and repeat those (fillet, chamfer, draft, thickness, patterns). No profile sketch has a `Block` constraint, and each has a driving dimension. | 0.25 |
| `editable` | At least two named dimensions change the solid in different ways, none changes nothing, and each returns the solid to where it was when set back. A 3% change up or down to any named dimension, or to any pad or pocket length typed as a number, still rebuilds one valid solid with no new closed void. | 0.25 |
| `compact` | At most 2x + 4 the reference solution's faces, 2x + 2 its features and 3x + 8 its sketch geometry. | 0.05 |
| `surface_match` | No point of the model's surface or the mesh's is farther from the other than 2% of the mesh's bounding-box diagonal. | 0.10 |
| `iou` | IoU with the mesh is 0.9 or more, in the mesh's own position. | 0.15 |

A named dimension is a named driving sketch constraint, an aliased constant spreadsheet cell or a
numeric property of a parameter object (a VarSet).

**The reward.** A run passes only when all six checks pass; its reward is then 1. Otherwise the reward
is the sum of the weights of the checks that passed, capped at 0.99:

- Without one valid solid, nothing counts: the reward is 0.
- Without a PartDesign tree of sketch-based features, only `valid` counts, whatever the IoU.
- With the tree, an IoU below 0.9 earns `0.15 * (IoU / 0.9)^2`.

**What the loop reads.** The grader writes four files to the trial's `verifier/` folder:

| File | Content |
| --- | --- |
| `reward.txt` | The reward, 1 only on a pass. |
| `results` | One `<check><TAB>PASS` or `<check><TAB>FAIL` line per check, always all six. |
| `metrics.json` | Numbers: `iou`, `surface_deviation`, the face, feature and sketch counts, and the dimension counts. A model with no valid solid has no `iou`. |
| `check.log` | Why each failed check failed. |

[publish.py](../publish.py) and [loop/summary.py](../loop/summary.py) read the first three. If FreeCAD
itself dies on a model, [verifier/grade.sh](verifier/grade.sh) still writes a grade: every check
failed, reward 0 and `grader_crashed` in `metrics.json`. The sweep over the dimensions has its
own limit, 100 s after the grader starts: a model with hundreds of named dimensions fails
`editable` there and keeps the grades of its other checks.

**Limits of the checks.**

- Design intent is judged by what a dimension changes, not by its name.
- A defect smaller than 2% of the diagonal passes `surface_match`.
- IoU is not pose-aligned, so a correct model in another position fails.
- A model with a profile sketch that is not fully constrained does not always get the same `editable`
  result, because FreeCAD's solver places the free geometry differently between recomputes.

## Splits

| Split | Tasks | Used for |
| --- | --- | --- |
| `train/` | 12: three per family (revolved, prismatic, shell, lofted), one of the three a harder variant | All that changes to the agent are proposed from. |
| `val/` | 12: the same families and layout, from other seeds | The keep decision. Experimenters never see it. |
| `test/` | 8, listed below | Read once, at the end. |
| `extra/` | 4, listed below | Outside the splits: not run by the loop. |

Train and val parts are between 20 and 120 mm. Test holds:

- **The harder variant of each family**, from a third seed (4 tasks).
- **Two size classes outside the train range**: small, 4 to 10 mm (`test-revolved-small`,
  `test-lofted-small`), and large, 300 to 800 mm (`test-prismatic-large`, `test-shell-large`).

`extra/` holds two parts of a fifth family, swept (`test-swept-01`, `test-swept-02`), and the
two hand-made parts of [parts/](../parts/) (`test-handmade-part-1`, `test-handmade-part-2`).

The generated parts come from [generator/gen.py](generator/gen.py), and the same arguments always give
the same part. [generator/suite.json](generator/suite.json) lists every task with its family, seed, size
class and whether it is the harder variant.

The reference solution of a generated task is the model its mesh was exported from. The first
hand-made part, a mug, is the exception: the model that came with it does not meet the Ethos, so
[generator/mug.py](generator/mug.py) rebuilds its reference solution from the mesh.

## Proof

Every task was proven before it was accepted, with [generator/prove.py](generator/prove.py):

- **An empty answer scores 0**, through Harbor (the `nop` agent).
- **The reference solution scores 1**, with every check passing, through Harbor (the `oracle` agent).
- **Every wrong model fails the checks it is wrong in and scores below 1**, through the task's own
  grader image with no network, graded afresh each time. A task needs at least five.
- **Another valid way to build the part scores 1**, where the generator has one (the revolved family:
  pads and a pocket in place of a revolution).

The wrong models and the checks each must fail (`MUST_FAIL` in `prove.py` is the rule):

| Wrong model | Must fail |
| --- | --- |
| `missing-feature`: a feature left out | `surface_match` (a large feature also fails `iou`, which is not required: a small one stays inside its tolerance) |
| `scripted-shape`, `wrapped-shape`: the right shape as a scripted static solid, alone or wrapped in a body | `sketch_tree`, `editable`, `compact` |
| `dead-dimensions`: named dimensions that drive nothing, beside one that does | `editable` |
| `block-pinned`: profiles pinned by `Block` constraints | `sketch_tree`, `editable` |
| `slice-stack`: a stack of traced slices (not buildable for `test-swept-02` and the two hand-made parts) | `compact`, `editable` |
| `detached`: the reference solution with every expression replaced by its value (the 26 tasks where one feature sits on another) | `editable` |

After the `editable` check gained its 3% rule, all 36 tasks were proven again on the same models, and
on one more wrong model: the reference solution with every expression replaced by its value, built for
the 26 tasks where one feature sits on another. It fails `editable` on all 26.

The proof files and the wrong models are not checked in: Eval Author keeps them in its private
workspace, `.eval-author/`, which is git-ignored. [Rerun](#rerun) shows how to repeat the empty-answer
and reference-solution proof on the checked-in tasks, and how to generate the wrong models of a task
again and prove it in full.

## Rerun

Run everything from the example root. Build the two images every task starts from (`loop/eval.sh` does
this before each job), and on macOS point Docker at Colima:

```bash
export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"   # macOS with Colima
docker build -t cad-env -f harness/Dockerfile harness
docker build -t cad-verifier evals/verifier
```

**One task**, through Harbor. The reference solution must get reward 1 and an empty answer 0; each
trial's grade is in `<trials-dir>/<trial-name>/verifier/`:

```bash
harbor trial start -p evals/train/train-prismatic-01 -a oracle --trials-dir runs/check --trial-name oracle
harbor trial start -p evals/train/train-prismatic-01 -a nop --trials-dir runs/check --trial-name nop
cat runs/check/oracle/verifier/reward.txt runs/check/nop/verifier/reward.txt
```

**A whole split.** `loop/summary.py` then prints the runs, how many passed and the checks passed: 12
of 12 runs and 72 of 72 checks for `oracle`, 0 and 0 for `nop`:

```bash
harbor run -y -p evals/train -a oracle -n 4 --jobs-dir runs --job-name train-oracle
harbor run -y -p evals/train -a nop -n 4 --jobs-dir runs --job-name train-nop
python3 loop/summary.py runs/train-oracle
python3 loop/summary.py runs/train-nop
```

**One saved model**, without Harbor, through the task's own grader image. The command prints the
reward and writes the four files to `runs/grade/`:

```bash
docker build -t cad-check evals/train/train-prismatic-01/tests
mkdir -p runs/grade
docker run --rm --network none \
  -v "$PWD/evals/train/train-prismatic-01/solution/reference-solution.FCStd:/app/model.FCStd:ro" \
  -v "$PWD/runs/grade:/logs/verifier" cad-check /tests/test.sh
```

**Generate a task again and prove it in full.** `build.py` writes the task to the folder you name
and its wrong models beside it, in `controls/`; the folder has to be inside the example. `prove.py`
then runs the empty answer, the reference solution and every wrong model, prints one line per model
and `PROVEN` or `NOT PROVEN`, and writes `proof.json`:

```bash
mkdir -p runs/regen/tasks
python3 evals/generator/build.py runs/regen/tasks train-prismatic-01
python3 evals/generator/prove.py runs/regen/tasks runs/regen/jobs train-prismatic-01
```

The generated mesh is byte-identical to the checked-in one.

`runs/` is git-ignored. On a Docker that cannot enforce Harbor's network rules, `build.py --open`
writes tasks with a public network.
