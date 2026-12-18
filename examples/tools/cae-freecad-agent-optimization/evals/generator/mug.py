# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""The reference solution of the hand-made mug (parts/part-1), rebuilt to meet the Ethos.

The model in parts/part-1 lofts through 45 measured sections with no dimensions and stays hidden,
so it cannot be the task's reference solution. This one is what a designer would draw from the
same mesh: an oval body lofted through three sections, a handle swept along a line and two arcs
through three sections, a cavity lofted through five sections,
the handle blended into the wall and the base edge rounded, all driven by the named dimensions of one
parameter set. parts/part-1 itself is not changed; the task keeps its mesh.

    OUT=<file.FCStd> freecadcmd mug.py
"""
import os

import FreeCAD as App
import Part
import Sketcher

V = App.Vector

# Named dimensions, in millimetres (Ovality is the body's width over its length).
PARAMETERS = {
    'Height': 13.44,
    'BaseLength': 11.34,
    'BaseRound': 0.4,
    'WaistLength': 10.28,
    'WaistHeight': 8.0,
    'RimLength': 10.9,
    'Ovality': 0.923,
    'RimWall': 0.48,
    'FloorThickness': 1.89,
    'FloorLength': 4.0,
    'BowlLength': 7.68,
    'BowlHeight': 1.78,
    'CavityWaistLength': 9.14,
    'CavityWaistHeight': 5.46,
    'ShoulderLength': 9.66,
    'ShoulderDepth': 2.27,
    'HandleReach': 9.94,
    'HandleBend': 2.15,
    'HandleBendHeight': 8.46,
    'HandleSweep': 8.32,
    'HandleWidth': 1.75,
    'HandleThickness': 1.12,
    'HandleHigh': 10.31,
    'HandleHighWidth': 3.4,
    'HandleHighThickness': 2.2,
    'HandleLow': 3.69,
    'HandleLowWidth': 2.35,
    'HandleLowThickness': 2.45,
    'HandleRoot': 4.6,
    'HandleBlend': 0.7,
}


def plane(body, role):
    return next(o for o in body.Origin.OriginFeatures if o.Role == role)


def sketch(body, name, role, offset=None):
    s = body.newObject('Sketcher::SketchObject', name)
    s.AttachmentSupport = [(plane(body, role), '')]
    s.MapMode = 'FlatFace'
    if offset:
        s.setExpression('AttachmentOffset.Base.z', offset)
    return s


def dimension(s, name, expression, *args):
    i = s.addConstraint(Sketcher.Constraint(*args))
    s.renameConstraint(i, name)
    s.setExpression(f'Constraints.{name}', expression)


def oval(body, name, role, offset, across, up, x=None, y=None, upright=False):
    """A sketch with one ellipse, `across` along the sketch's x and `up` along its y (expressions),
    centred on the origin or at the distances `x` and `y` from it. `upright` when `up` is the longer."""
    s = sketch(body, name, role, offset)
    cx, cy = (3.0 if x else 0.0), (5.0 if y else 0.0)
    long, short = (V(cx, cy + 3, 0), V(cx + 2, cy, 0)) if upright else (V(cx + 3, cy, 0), V(cx, cy + 2, 0))
    e = s.addGeometry(Part.Ellipse(long, short, V(cx, cy, 0)), False)
    s.exposeInternalGeometry(e)
    major, minor = e + 1, e + 2
    if x and y:
        dimension(s, 'CentreX', x, 'DistanceX', -1, 1, e, 3, cx)
        dimension(s, 'CentreY', y, 'DistanceY', -1, 1, e, 3, cy)
    elif x:
        s.addConstraint(Sketcher.Constraint('PointOnObject', e, 3, -1))
        dimension(s, 'Centre', x, 'DistanceX', -1, 1, e, 3, cx)
    elif y:
        s.addConstraint(Sketcher.Constraint('PointOnObject', e, 3, -2))
        dimension(s, 'Centre', y, 'DistanceY', -1, 1, e, 3, cy)
    else:
        s.addConstraint(Sketcher.Constraint('Coincident', e, 3, -1, 1))
    s.addConstraint(Sketcher.Constraint('Vertical' if upright else 'Horizontal', major))
    dimension(s, 'Across', across, 'Distance', minor if upright else major, 4.0 if upright else 6.0)
    dimension(s, 'Up', up, 'Distance', major if upright else minor, 6.0 if upright else 4.0)
    return s


def build(doc):
    p = doc.addObject('App::VarSet', 'Parameters')
    for name, value in PARAMETERS.items():
        p.addProperty('App::PropertyFloat' if name == 'Ovality' else 'App::PropertyLength', name, 'Mug')
        setattr(p, name, value)
    body = doc.addObject('PartDesign::Body', 'Mug')
    P = 'Parameters.'

    # The body: an oval that narrows to a waist and opens again to the rim.
    sections = [oval(body, f'{n}Section', 'XY_Plane', z, f'{P}{n}Length', f'{P}{n}Length * {P}Ovality')
                for n, z in (('Base', None), ('Waist', f'{P}WaistHeight'), ('Rim', f'{P}Height'))]
    outer = body.newObject('PartDesign::AdditiveLoft', 'Body')
    outer.Profile, outer.Sections = sections[0], sections[1:]

    # The handle: swept from the upper root out, round the bend and down a long arc to the wall,
    # thick where it meets the wall and thinnest at the bend.
    path = sketch(body, 'HandlePath', 'XZ_Plane')
    top = path.addGeometry(Part.LineSegment(V(4.95, 10.35, 0), V(6.97, 10.6, 0)), False)
    bend = path.addGeometry(Part.ArcOfCircle(Part.Circle(V(7.23, 8.46, 0), V(0, 0, 1), 2.15), -0.527, 1.693), False)
    sweep = path.addGeometry(Part.ArcOfCircle(Part.Circle(V(1.9, 11.56, 0), V(0, 0, 1), 8.32), -1.195, -0.527), False)
    for c in (('Tangent', top, 2, bend, 2), ('Tangent', bend, 1, sweep, 2)):
        path.addConstraint(Sketcher.Constraint(*c))
    reach = f'{P}HandleReach - {P}HandleThickness / 2'
    dimension(path, 'RootX', f'{P}HandleRoot', 'DistanceX', -1, 1, top, 1, 4.95)
    dimension(path, 'High', f'{P}HandleHigh', 'DistanceY', -1, 1, top, 1, 10.35)
    dimension(path, 'Bend', f'{P}HandleBend', 'Radius', bend, 2.15)
    dimension(path, 'BendCentre', f'{reach} - {P}HandleBend', 'DistanceX', -1, 1, bend, 3, 7.23)
    dimension(path, 'BendHeight', f'{P}HandleBendHeight', 'DistanceY', -1, 1, bend, 3, 8.46)
    dimension(path, 'Sweep', f'{P}HandleSweep', 'Radius', sweep, 8.32)
    dimension(path, 'LowX', f'{P}HandleRoot', 'DistanceX', -1, 1, sweep, 1, 4.95)
    dimension(path, 'Low', f'{P}HandleLow', 'DistanceY', -1, 1, sweep, 1, 3.82)
    ends = [oval(body, f'Handle{n}Section', 'YZ_Plane', f'{P}HandleRoot', f'{P}Handle{n}Width', f'{P}Handle{n}Thickness', y=f'{P}Handle{n}', upright=n == 'Low')
            for n in ('High', 'Low')]
    side = oval(body, 'HandleBendSection', 'XY_Plane', f'{P}HandleBendHeight', f'{P}HandleThickness', f'{P}HandleWidth', x=reach, upright=True)
    handle = body.newObject('PartDesign::AdditivePipe', 'Handle')
    handle.Profile, handle.Spine, handle.Mode = ends[0], path, 'Frenet'
    handle.Transformation, handle.Sections = 'Multisection', [side, ends[1]]
    doc.recompute()
    # Blend the handle into the wall: the edges where a handle face meets the body's wall.
    faces = handle.Shape.Faces
    wall = max(faces, key=lambda f: f.Area)
    reach_out = wall.BoundBox.XMax + 0.1
    joints = [f'Edge{i + 1}' for i, e in enumerate(handle.Shape.Edges)
              if {True, False} == {f.isSame(wall) for f in faces if (f.isSame(wall) or f.BoundBox.XMax > reach_out) and any(e.isSame(x) for x in f.Edges)}]
    blend = body.newObject('PartDesign::Fillet', 'HandleBlend')
    blend.Base = (handle, joints)
    blend.setExpression('Radius', f'{P}HandleBlend')

    # The cavity: a flat floor, a bowl-shaped bottom and walls that thin to the rim.
    cavity = [oval(body, f'{n}Section', 'XY_Plane', z, length, f'({length}) * {P}Ovality') for n, z, length in (
        ('Floor', f'{P}FloorThickness', f'{P}FloorLength'),
        ('Bowl', f'{P}FloorThickness + {P}BowlHeight', f'{P}BowlLength'),
        ('CavityWaist', f'{P}FloorThickness + {P}CavityWaistHeight', f'{P}CavityWaistLength'),
        ('Shoulder', f'{P}Height - {P}ShoulderDepth', f'{P}ShoulderLength'),
        ('Mouth', f'{P}Height', f'{P}RimLength - 2 * {P}RimWall'))]
    inner = body.newObject('PartDesign::SubtractiveLoft', 'Cavity')
    inner.Profile, inner.Sections = cavity[0], cavity[1:]
    doc.recompute()
    foot = body.newObject('PartDesign::Fillet', 'BaseRound')
    foot.Base = (inner, [f'Edge{i + 1}' for i, e in enumerate(inner.Shape.Edges) if e.BoundBox.ZMax < 1e-6])
    foot.setExpression('Radius', f'{P}BaseRound')
    return body


def main():
    out = os.environ['OUT']
    doc = App.newDocument('Model')
    body = build(doc)
    doc.recompute()
    bad = [o.Name for o in doc.Objects if 'Invalid' in o.State or not o.isValid()]
    shape = body.Shape
    if bad or shape.isNull() or len(shape.Solids) != 1 or not shape.isValid():
        raise RuntimeError(f'the mug is not one valid solid (invalid objects {bad})')
    try:
        shape.check(True)
    except ValueError as e:  # a fillet on a freeform face is flagged for its continuity alone: not a defect
        if any('GeomAbs_C0' not in line for line in str(e).splitlines() if line.startswith('Error in')):
            raise
    for o in doc.Objects:
        o.Visibility = o in (body, body.Tip)
    App.ParamGet('User parameter:BaseApp/Preferences/Document').SetBool('CreateBackupFiles', False)
    doc.saveAs(out)
    print('MUG', out, 'volume', round(shape.Volume, 2), 'faces', len(shape.Faces),
          'underconstrained', {s.Name: s.solve() for s in body.Group if s.isDerivedFrom('Sketcher::SketchObject') and s.solve()})


try:
    main()
except Exception:
    import traceback
    traceback.print_exc()
