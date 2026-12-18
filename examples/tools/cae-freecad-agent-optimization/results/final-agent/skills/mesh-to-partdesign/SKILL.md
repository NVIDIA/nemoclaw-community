---
name: mesh-to-partdesign
description: How to turn a triangle mesh (OBJ) into an editable FreeCAD 1.1 PartDesign model, headless. Measuring the mesh in its own frame (meshtools.py), building sketch-driven features with named dimensions in the mesh's pose (pd.py), and the FreeCAD 1.1 API facts and pitfalls. Read it before any mesh-to-CAD task.
---
<!-- SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved. -->
<!-- SPDX-License-Identifier: Apache-2.0 -->

# Mesh to PartDesign

What a designer accepts: **one PartDesign Body, in the mesh's own position**, whose shape comes
from **sketches** (fully constrained by dimensions, no `Block`) driving Pad, Pocket, Revolution
or Loft features, with **named dimensions** (a diameter, a height, a wall thickness, a hole size)
that each change the part when edited and still rebuild one solid. About one face per surface of
the part. Not accepted, whatever the fit: `Part.make...` shapes, booleans, a `Part::Feature`, a
shape copied from the mesh, a stack of slices, a model at the origin instead of where the mesh is.

Two helper modules sit beside this file. They are small building blocks; you decide the features.

```python
import sys; sys.path.insert(0, '/agent/skills/mesh-to-partdesign')
import meshtools as mt   # numpy only: measuring
import pd                # FreeCAD: body, sketches, features, save
```

Run scripts as files and drop FreeCAD's progress lines, which are thousands of characters:
`freecadcmd build.py 2>&1 | grep -a -v '%)' | tail -40`. Each command is a new process. A script
that raises prints `Exception while processing file` and still exits 0.

## Step 1: measure (one command, then at most one script of your own)

`python3 /agent/skills/mesh-to-partdesign/meshtools.py /app/reference.obj` prints:

- volume, area, world bounding box, whether the mesh is closed;
- **flat directions**: each direction that carries flat faces, with the plane offsets along it,
  their areas and which way each face looks (`side`). Opposite sides at two offsets are the two
  ends of a slab; a third level between them that looks the same way as one end is a step or
  the floor of a cavity that opens at the other end;
- **REVOLVED** with a score when the vertices collapse onto a few (height, radius) pairs: the
  part is that profile turned about the axis. The `profile` line lists the pairs with how often
  each occurs; pairs that occur only a few times belong to features that are not revolved
  (a square base, holes) and are modelled separately. The **revolved outline** line gives the
  same profile as (radius, height) corners in drawing order, one segment per straight wall:
  pass those points to `pd.polygon` as they are, do not reorder the pairs yourself. An `OPEN`
  outline ends where the revolved surface meets the other features: close it yourself (down to
  their level, or to the axis), so that the revolved solid overlaps them;
- a **proposed frame**: origin and unit vectors X, Y, Z in world coordinates, Z along the part
  axis, origin on the axis (or the centre of the outline) at the lowest level. For a part that
  is not revolved, Z is the flat direction along which nothing is undercut, so a cavity is seen
  from its opening (closed end at Z=0, rim at the top): build in this frame;
- in that frame: the extent, the **outline of every flat face at each Z level** and the
  **cross-section at 25, 50 and 75 % of the height**, each loop named as a circle (centre,
  diameter), a rectangle (centre, size along X and Y, angle) or a polygon (corners);
- **slanted flat faces**, with the X, Y, Z range each covers: a ramp, chamfer or draft. The
  outline changes with height there, so the feature under it is not a plain pad: sketch its
  side view (a `pd.polygon` on `'XZ'` or `'YZ'` with one slanted segment) and pad it across.

Read it like a drawing:

- The same loop at two levels is a prism between them. A loop on an end face that appears again
  on an intermediate level is a blind pocket from that end, as deep as the distance between the
  levels. A loop on both end faces and in every section is a through hole. The largest loop of
  a level is the outside; loops inside it are holes or cavities.
- Sections that change in proportion to height, between two different end outlines, are a loft
  between those two outlines. Circular sections whose diameter changes linearly are a cone:
  a revolved profile with one slanted line.
- A polygon with `N corners, M of them on a circle` is that circle with a notch or a tab at the
  corners listed as off it: two simple features that overlap (the circle, and a rectangle
  through those corners), never a polygon through all the points.
- To measure in another frame or at other heights: `mt.make_frame(w, u_hint)`, `mt.to_frame`,
  `mt.level_loops`, `mt.section_loops`, `mt.describe`.
- Mesh circles are inscribed polygons: the reported diameter is the true one, and the mesh
  volume of a round part is slightly below the true volume.
- **Check your reading with arithmetic before building**: the volume of the features you plan
  (prisms, cylinders, cones, minus holes and cavities) must match the mesh volume to about one
  percent. If it does not, a feature is missing or misread; look again at the levels.

Every function in `meshtools.py` has a docstring; `mt.report` shows how they combine.

## Step 2: build (one script)

```python
import FreeCAD as App
doc = App.newDocument('Model')                 # the name the task asks for
body = pd.new_body(doc, origin, X, Y, Z)       # the measured frame: this puts the part in the mesh's pose
s = pd.sketch(body, 'XY', 'BaseOutline')       # body coordinates = frame coordinates of the report
pd.rectangle(s, length, width, names=('Length', 'Width'))
pd.layout_dim(s, 'Height', height)             # a height is a named dimension, entered once
base = pd.pad(body, s, height)                 # along +Z; save binds this number to Height
...
pd.save(doc, '/app/model.FCStd')               # prints bindings, problems, solids, volume, world bbox
```

Pass `origin`, `X`, `Y`, `Z` with all the digits the report printed. Building blocks (see the
docstrings in `pd.py`):

| Call | Gives |
| --- | --- |
| `pd.sketch(body, plane, name, offset)` | a sketch on `'XY'`, `'XZ'` or `'YZ'`, moved along the plane normal by a number or by an expression (`'Base.Constraints.Height'`) |
| `pd.rectangle(s, w, h, cx, cy, names, exprs)` | a rectangle symmetric about its centre, two size dimensions |
| `pd.circle(s, diameter, cx, cy, name, expr)` | a circle with a diameter dimension |
| `pd.polygon(s, points, names)` | any closed straight-sided outline, dimensioned by segment lengths; for a revolve profile on `'XZ'` the points are (radius, height) |
| `pd.layout_dim(s, name, value)` | a named length that is not an edge: a height, a step level, a wall or floor thickness. It changes the part only through what follows it |
| `pd.dim(s, kind, refs, value, name, expr)` | one more dimension constraint |
| `pd.pad`, `pd.pocket`, `pd.revolve`, `pd.loft` | one feature from a sketch; a pad length or pocket depth is a number or an expression string |
| `pd.problems(doc)`, `pd.save(doc, path)` | failed features, under-constrained sketches, layout dimensions that drive nothing; save binds typed numbers to named lengths first and keeps the label |

Rules that keep the model editable:

- **One feature per design intent**: one revolved profile for everything round about the axis;
  one pad for the main block; one pocket per kind of cut-out; holes in their own sketch, so the
  hole size is its own dimension. Equal holes share one diameter: name the first, give the
  others `expr='Constraints.HoleDiameter'`.
- **Every height, level or thickness is one named dimension, entered once**, and every feature
  that ends or starts there follows it, so that an edit cannot detach or bury a feature or
  turn a through hole blind. Put them all in the first sketch with `pd.layout_dim`, then:
  - where the same number repeats, type it: a pad length, a blind depth, the `offset` of a
    sketch on top of a pad or of a loft's far section, the height where an `'XZ'` profile
    starts. `pd.save` binds each to the dimension, also when it is the sum or the difference
    of two, and prints `X follows Y`. Read those lines: every pad, blind pocket and raised
    sketch must be there or carry your own expression string
    (`pd.pocket(body, s, 'Pad.Length - Base.Constraints.Floor')`, `offset='Pad.Length'`);
  - levels that add up (total = lower part + upper part) are two dimensions, never three:
    name two, the third is then bound as their sum or difference;
  - a cavity that leaves a wall: inner outline with
    `exprs=('Outer.Constraints.Length - 2 * Outer.Constraints.Wall', ...)`.
- Name the sizes a designer edits. Leave positions and expression-driven constraints unnamed: a
  named constraint that an expression drives ignores edits and counts as a dimension that drives
  nothing.
- A pocket cuts against its sketch normal. A sketch on the base (`'XY'`, offset 0) with the
  material above needs `into_normal=True`; a sketch placed on the top cuts downward as it is;
  `depth=None` cuts through both ways.
- Sketch on origin planes plus offsets only; do not attach to faces or edges of earlier features.
- Round things are circles and revolves, never polygons with many sides. A straight wall is
  one segment, whatever the number of vertex rings the mesh has along it.

## Step 3: check (one script, a new process)

`pd.save` already printed the solid count, the volume and the world bounding box. Compare them
with the mesh: the bounding box must equal the mesh's world bounding box (a pose error shows
here at once) and the volume must match within about one percent. `PROBLEMS:` lists failed
features; FreeCAD does not raise when a feature fails, the body silently keeps its last good
shape. Then, in a new process: `doc = App.openDocument('/app/model.FCStd'); doc.recompute()`,
`pd.problems(doc)`, `body.Shape.check(True)` (raises if the solid is not clean), and edit one
named dimension (`sketch.setDatum('Wall', App.Units.Quantity(v, 'mm'))`, recompute) to see the
volume change and still one solid. Report the numbers you measured, not that it ran.

If the numbers are off, fix the feature that is wrong (compare levels and loops with what you
built) rather than starting again.

## FreeCAD 1.1 facts

- `doc.recompute()` never raises for a failed feature: look for `'Invalid' in obj.State`.
- `sketch.solve()` returns 0 for a free sketch too; the degrees of freedom are `sketch.DoF`.
- An expression names a dimension by its full path, `SketchName.Constraints.DimName`
  (`Constraints.DimName` inside the same sketch) or `Pad.Length`; a bare `DimName` does not
  resolve and the feature fails. A constraint has no `Index` or `ID`: its index is its position
  in `sketch.Constraints` (`enumerate`), or the value `pd.dim` returned.
- `setDatum` with a value the sketch cannot solve raises `Invalid constraint index`: the value
  was refused, the index is fine.
- `doc.saveAs` replaces `doc.Label` with the file name (`pd.save` restores it). There is no
  `doc.close()`: use `App.closeDocument(doc.Name)`.
- Headless there is no `ViewObject`; set `obj.Visibility` instead. Leave only the Body visible
  at the top level: no helper shapes, wires or the imported mesh in the document.
- `Midplane` is deprecated: use `SideType` (`'One side'`, `'Two sides'`, `'Symmetric'`).
- On an `'XZ'` sketch, sketch x is body X and sketch y is body Z.
- An ellipse: `Part.Ellipse`, then `sketch.exposeInternalGeometry(i)`; its axis lines take
  `Distance` dimensions. A loft through sections of the same kind and segment count rebuilds
  reliably; more than two sections need `pd.loft(body, [s0, s1, s2])`.
