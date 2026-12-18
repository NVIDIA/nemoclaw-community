# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Write SRC as an OBJ mesh at DST. Run with: SRC=... DST=... freecadcmd fc.py

SRC is a mesh (OBJ or STL) or a FreeCAD model (.FCStd). A model's feature tree and named sketch
dimensions are written to DIMS as JSON. A model is reopened as the scorer
does (evals/verifier/check_model.py, load: every object touched, recomputed; keep the two
alike) and its single PartDesign Body is tessellated, finely enough to see, relative to the
part's size; with no Body, the visible top-level shapes are. Writes nothing when there is
nothing to show.
"""
import json
import math
import os

import FreeCAD
import Mesh
import MeshPart
import Part

src, dst = os.environ['SRC'], os.environ['DST']
if src.lower().endswith('.fcstd'):
    doc = FreeCAD.openDocument(src)
    for obj in doc.Objects:
        obj.touch()
    doc.recompute()
    named = [(c, s) for s in doc.Objects if s.TypeId == 'Sketcher::SketchObject' for c in s.Constraints if c.Name]
    bodies = [o for o in doc.Objects if o.TypeId == 'PartDesign::Body']
    tree = []  # each feature of the body, with the sketch it is built on beneath it
    for feature in (bodies[0].Group if len(bodies) == 1 else []):
        if feature.TypeId.startswith('PartDesign::'):
            tree.append({'label': feature.Label, 'type': feature.TypeId.split('::')[1], 'depth': 1})
            profile = getattr(feature, 'Profile', None)
            if profile and profile[0]:
                tree.append({'label': profile[0].Label, 'type': 'Sketch', 'depth': 2})
    with open(os.environ['DIMS'], 'w') as f:
        json.dump({'tree': tree, 'dimensions': [  # FreeCAD keeps an angle constraint in radians
            {'name': c.Name, 'sketch': s.Label, **({'unit': 'deg', 'value': round(math.degrees(c.Value), 2)}
                                                   if c.Type == 'Angle' else {'unit': 'mm', 'value': round(c.Value, 2)})}
            for c, s in named]}, f)
    shapes = [bodies[0].Shape] if len(bodies) == 1 else [
        o.Shape for o in doc.Objects if not o.InList and getattr(o, 'Visibility', False)
        and hasattr(o, 'Shape') and not o.Shape.isNull()]
    if not shapes:
        raise RuntimeError('no shape to show')
    shape = Part.makeCompound(shapes)
    mesh = MeshPart.meshFromShape(Shape=shape, LinearDeflection=max(1e-3 * shape.BoundBox.DiagonalLength, 0.01),
                                  AngularDeflection=0.15, Relative=False)
else:
    mesh = Mesh.Mesh(src)
if not mesh.CountFacets:
    raise RuntimeError('no triangles')
mesh.write(dst)
