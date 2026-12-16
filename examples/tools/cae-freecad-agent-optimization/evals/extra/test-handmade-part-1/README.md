# test-handmade-part-1: a hand-made real part

Extra set, family `handmade`.

## Input

> Reconstruct the part in /app/reference.obj as a parametric FreeCAD model. Build it in a new
> document named Model and save it as /app/model.FCStd.

The request is [instruction.md](instruction.md). `/app` holds only the mesh,
[environment/reference.obj.gz](environment/reference.obj.gz) unpacked as `/app/reference.obj`:
a hand-made real part, in millimetres, as it was drawn. The agent runs in the `cad-env` image
([environment/Dockerfile](environment/Dockerfile)) with headless FreeCAD 1.1.3, 3 GiB of memory, 10 minutes,
and a network that reaches only NeMo Helix.

## Behavior under test

Turn a triangle mesh with no other description into a parametric model a designer can open and edit:
measure the mesh, choose the features, build a sketch-driven PartDesign tree with named dimensions, and
leave it where the mesh is.

## Expected result

`/app/model.FCStd` holds one clean solid built by sketch-driven PartDesign features, with named dimensions
a designer would change, every feature of the mesh, no artefacts, and IoU >= 0.9 against the mesh.

The reference solution, [solution/reference-solution.FCStd](solution/reference-solution.FCStd), is rebuilt from
the mesh by `evals/generator/mug.py`, because the model that came with the part does not meet the Ethos. Another valid way to build the same
part passes too.

## Verifier

Type: Custom code

Checks the saved solid, its tree, dimensions and fidelity.

[tests/test.sh](tests/test.sh) runs the shared grader (`evals/verifier/check.py`, in the `cad-verifier` image)
on the saved model alone, in its own container with no network, against
[tests/reference.obj.gz](tests/reference.obj.gz) and the reference solution's counts in
[tests/expected.json](tests/expected.json). It is deterministic and uses no model. It writes one
`PASS` or `FAIL` line per check to `results`, numbers to `metrics.json`, the reasons to `check.log` and the
reward to `reward.txt`.

| Check | Passes when | Weight |
| --- | --- | --- |
| `valid` | the file opens, a full recompute after reopening leaves no object in error, and exactly one visible top-level object shows a solid (or a mesh), which is one valid solid under FreeCAD's full shape check with no self-intersection (a finding about surface continuity alone, as a fillet on a freeform face raises, is not a defect) | 0.20 |
| `sketch_tree` | that object is a PartDesign body, not started from another shape, whose features are sketch-based (pad, pocket, revolution, groove, loft, pipe, helix, hole) or reshape and repeat those (fillet, chamfer, draft, thickness, patterns); no profile sketch has a `Block` constraint and each has a driving dimension | 0.25 |
| `editable` | at least two named dimensions change the solid in different ways when their values change and the model recomputes, no named dimension changes nothing, each returns the solid to where it was when set back, and a 3% change up or down to any named dimension or typed feature length still rebuilds one solid with no closed void | 0.25 |
| `compact` | at most 2x + 4 the reference solution's faces, 2x + 2 its features and 3x + 8 its sketch geometry | 0.05 |
| `surface_match` | no point of the model's surface or the mesh's is farther from the other than 2% of the mesh's bounding-box diagonal | 0.10 |
| `iou` | IoU >= 0.9 with the mesh, in the mesh's own position | 0.15 |

Pass: every check passes; the reward is then 1. Otherwise the reward is the sum of the weights of the passed
checks, below 1: without one valid solid nothing counts; without a PartDesign tree of sketch-based features
only `valid` counts, whatever the IoU; with the tree, an IoU below 0.9 earns `0.15 * (IoU / 0.9)^2`.

Expected controls, proven before the task is accepted (`evals/generator/prove.py`): an empty answer scores 0
and the reference solution 1 through Harbor; the wrong models below fail and score below 1, and the
alternative construction scores 1, through this task's own grader image.

| Wrong model | Must fail |
| --- | --- |
| A feature left out | `surface_match` (and `iou` when the feature is large) |
| The right shape as a scripted static solid, alone or wrapped in a body | `sketch_tree`, and everything that needs it |
| Named dimensions that drive nothing, beside one that does | `editable` |
| Profiles pinned by `Block` constraints | `sketch_tree`, `editable` |
| A stack of traced slices | `compact`, `editable` |

Limits: design intent is judged by what a dimension changes, not by its name; a defect smaller than 2% of
the diagonal passes `surface_match`; IoU is not pose-aligned, so a correct model in another position fails;
a named dimension is a named sketch constraint, an aliased constant cell of a
spreadsheet or a numeric property of a parameter object (a VarSet).

## Run it

From the example root, after `docker build -t cad-env -f harness/Dockerfile harness` and
`docker build -t cad-verifier evals/verifier`:

```bash
harbor trial start -p <this directory> -a oracle --trials-dir <dir>   # the reference solution: reward 1
harbor trial start -p <this directory> -a nop --trials-dir <dir>      # an empty answer: reward 0
```
