# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Small FreeCAD 1.1 PartDesign building blocks (headless, freecadcmd).

    import sys; sys.path.insert(0, '/agent/skills/mesh-to-partdesign')
    import pd
Each function adds one thing (a body, a sketch, one fully constrained outline, one feature).
You choose the features, their order, sizes and names. Sketch outlines made here carry
dimension constraints, never Block constraints.
"""
import re

import FreeCAD as App
import Part
import Sketcher

V = App.Vector
EPS = 1e-6


def new_body(doc, origin=(0, 0, 0), X=(1, 0, 0), Y=(0, 1, 0), Z=(0, 0, 1)):
    """A PartDesign Body placed in the mesh's pose: body coordinates are the measured frame
    (origin and unit vectors X, Y, Z in world coordinates, right-handed)."""
    body = doc.addObject('PartDesign::Body', 'Body')
    body.Placement = App.Placement(V(*origin), App.Rotation(V(*X), V(*Y), V(*Z), 'ZXY'))
    return body


def sketch(body, plane='XY', name='Sketch', offset=0.0):
    """A sketch on an origin plane of the body ('XY', 'XZ', 'YZ'), moved along the plane normal
    by `offset`: a number, or an expression string such as 'Base.Constraints.Height' so the
    sketch follows that dimension. On 'XZ' the sketch's horizontal is body X and its vertical
    is body Z (use it for a revolve profile: sketch x = radius, sketch y = height)."""
    s = body.newObject('Sketcher::SketchObject', name)
    s.AttachmentSupport = [([f for f in body.Origin.OriginFeatures if f.Role == plane + '_Plane'][0], '')]
    s.MapMode = 'FlatFace'
    if isinstance(offset, str):
        s.setExpression('AttachmentOffset.Base.z', offset)
    elif offset:
        s.AttachmentOffset = App.Placement(V(0, 0, offset), App.Rotation())
    s.Visibility = False
    return s


def dim(s, kind, refs, value, name=None, expr=None):
    """One dimension constraint: kind 'DistanceX', 'DistanceY', 'Distance', 'Diameter', 'Radius';
    refs = the geometry/point ids before the value. Named when `name` is given (a designer's
    dimension, edit with s.setDatum(name, App.Units.Quantity(v, 'mm'))). With `expr` the value
    follows another dimension, e.g. 'Outer.Constraints.Width - 2 * Constraints.Wall'; leave
    such a constraint unnamed, because a named one driven by an expression ignores setDatum."""
    i = s.addConstraint(Sketcher.Constraint(kind, *refs, value))
    if expr:
        s.setExpression(f'Constraints[{i}]', expr)
    elif name:
        s.renameConstraint(i, name)
    return i


def layout_dim(s, name, value):
    """A named length that is not an edge of the outline (a height, a wall or floor thickness):
    one construction line from the sketch origin carrying it. It changes the part only through
    what follows it: a feature length or offset typed with the same value (bound by `save`,
    see `follow`) or an expression '<Sketch>.Constraints.<name>'."""
    g = s.addGeometry(Part.LineSegment(V(0, 0, 0), V(0, -value, 0)), True)
    s.addConstraint(Sketcher.Constraint('Coincident', g, 1, -1, 1))
    s.addConstraint(Sketcher.Constraint('PointOnObject', g, 2, -2))
    return dim(s, 'Distance', (g, 1, g, 2), value, name)


def _place(s, g, p, x, y, names=(None, None)):
    """Fix point p of geometry g at (x, y) from the sketch origin."""
    if abs(x) < EPS and abs(y) < EPS:
        s.addConstraint(Sketcher.Constraint('Coincident', g, p, -1, 1))
        return
    for val, axis, kind, nm in ((x, -2, 'DistanceX', names[0]), (y, -1, 'DistanceY', names[1])):
        if abs(val) < EPS:
            s.addConstraint(Sketcher.Constraint('PointOnObject', g, p, axis))
        else:
            dim(s, kind, (-1, 1, g, p), val, nm)


def circle(s, diameter, cx=0.0, cy=0.0, name=None, expr=None, pos_names=(None, None)):
    """A circle with a Diameter dimension (named by `name`, or following `expr`), its centre
    fixed at (cx, cy). Returns the geometry id."""
    g = s.addGeometry(Part.Circle(V(cx, cy, 0), V(0, 0, 1), diameter / 2), False)
    dim(s, 'Diameter', (g,), diameter, name, expr)
    _place(s, g, 3, cx, cy, pos_names)
    return g


def rectangle(s, width, height, cx=0.0, cy=0.0, names=(None, None), exprs=(None, None),
              pos_names=(None, None)):
    """An axis-aligned rectangle, width along sketch x and height along sketch y, symmetric
    about its centre (cx, cy), so a size change never shifts it. names = names of the two size
    dimensions; exprs = expressions for them instead (an inner outline that follows an outer
    one). Returns the four line ids."""
    x0, x1, y0, y1 = cx - width / 2, cx + width / 2, cy - height / 2, cy + height / 2
    pts = [V(x0, y0, 0), V(x1, y0, 0), V(x1, y1, 0), V(x0, y1, 0)]
    g = [s.addGeometry(Part.LineSegment(pts[i], pts[(i + 1) % 4]), False) for i in range(4)]
    for i in range(4):
        s.addConstraint(Sketcher.Constraint('Coincident', g[i], 2, g[(i + 1) % 4], 1))
        s.addConstraint(Sketcher.Constraint('Horizontal' if i % 2 == 0 else 'Vertical', g[i]))
    if abs(cx) < EPS and abs(cy) < EPS:
        s.addConstraint(Sketcher.Constraint('Symmetric', g[0], 1, g[2], 1, -1, 1))
    else:
        c = s.addGeometry(Part.Point(V(cx, cy, 0)), True)
        s.addConstraint(Sketcher.Constraint('Symmetric', g[0], 1, g[2], 1, c, 1))
        _place(s, c, 1, cx, cy, pos_names)
    dim(s, 'DistanceX', (g[0], 1, g[0], 2), width, names[0], exprs[0])
    dim(s, 'DistanceY', (g[1], 1, g[1], 2), height, names[1], exprs[1])
    return g


def polygon(s, points, names=None, prefix='L'):
    """A closed outline of straight segments through `points` [(x, y), ...] (do not repeat the
    first point), fully constrained by lengths, not positions: horizontal and vertical segments
    get Horizontal/Vertical and one length each, slanted ones a DistanceX and a DistanceY; the
    first point is fixed from the sketch origin. Dimensions the closed outline does not need
    are skipped. Returns {key: constraint name}; keys are 'x0', 'y0' (first point from the
    origin) and 'dx<i>', 'dy<i>' (segment i, from point i to point i+1). names = {key: name}
    renames the ones you choose (e.g. {'x0': 'BoreRadius', 'dy3': 'FlangeThickness'}); the
    other lengths are named prefix+key, and 'x0'/'y0' stay unnamed unless you name them (name
    'x0' in a revolve profile: it is a radius; a mere position moves nothing). Use it for a revolve profile (x = radius, y = height) or any
    polygonal pad or pocket outline."""
    names, n, made = names or {}, len(points), {}
    P = [V(float(x), float(y), 0) for x, y in points]
    scale = max(max(abs(p.x), abs(p.y)) for p in P) or 1.0
    g = [s.addGeometry(Part.LineSegment(P[i], P[(i + 1) % n]), False) for i in range(n)]
    for i in range(n):
        s.addConstraint(Sketcher.Constraint('Coincident', g[i], 2, g[(i + 1) % n], 1))
    d = [P[(i + 1) % n] - P[i] for i in range(n)]
    for i in range(n):
        if abs(d[i].y) < 1e-6 * scale:
            s.addConstraint(Sketcher.Constraint('Horizontal', g[i]))
        elif abs(d[i].x) < 1e-6 * scale:
            s.addConstraint(Sketcher.Constraint('Vertical', g[i]))
    todo = [('x0', 'DistanceX', (-1, 1, g[0], 1), P[0].x), ('y0', 'DistanceY', (-1, 1, g[0], 1), P[0].y)]
    for i in range(n):
        for key, kind, val in ((f'dx{i}', 'DistanceX', d[i].x), (f'dy{i}', 'DistanceY', d[i].y)):
            if abs(val) > 1e-6 * scale:
                todo.append((key, kind, (g[i], 1, g[i], 2) if val > 0 else (g[i], 2, g[i], 1), abs(val)))
    for key, kind, refs, val in todo:
        if s.solve() == 0 and s.DoF == 0:
            break
        if abs(val) < 1e-6 * scale:                    # the first point lies on an axis
            i = s.addConstraint(Sketcher.Constraint('PointOnObject', refs[2], refs[3], -2 if key == 'x0' else -1))
            if s.solve() < 0:
                s.delConstraint(i)
            continue
        before = s.DoF
        i = s.addConstraint(Sketcher.Constraint(kind, *refs, val))
        if s.solve() < 0 or s.DoF >= before:
            s.delConstraint(i)
            s.solve()
            continue
        if key in names or key[0] == 'd':               # a position is named only on request
            made[key] = names.get(key, prefix + key)
            s.renameConstraint(i, made[key])
    return made


def _length(f, value):
    if isinstance(value, str):
        f.setExpression('Length', value)
    else:
        f.Length = value


def pad(body, s, length, name='Pad'):
    """Extrude a closed sketch along its normal (+Z of the body for an 'XY' sketch). length is
    a number, or an expression string for a length that is derived from others, e.g.
    'Base.Constraints.Height - Base.Constraints.Step'."""
    f = body.newObject('PartDesign::Pad', name)
    f.Profile = s
    _length(f, length)
    return f


def pocket(body, s, depth=None, name='Pocket', into_normal=False, expr=None):
    """Cut a closed sketch out of the solid. depth=None cuts through everything, both ways.
    A pocket cuts against the sketch normal (downward from a sketch on top of the part); for a
    sketch on the base with the material above it, pass into_normal=True, or nothing is cut.
    expr (or a string as depth) sets the depth by expression, e.g.
    'Pad.Length - Rim.Constraints.Floor'."""
    f = body.newObject('PartDesign::Pocket', name)
    f.Profile = s
    if depth is None and not expr:
        f.Type, f.SideType = 'ThroughAll', 'Symmetric'
    else:
        f.Reversed = into_normal
        _length(f, expr or depth)
    return f


def revolve(body, s, name='Revolution', angle=360.0):
    """Revolve a closed profile sketch about its own vertical axis (profile on x >= 0)."""
    f = body.newObject('PartDesign::Revolution', name)
    f.Profile, f.ReferenceAxis, f.Angle = s, (s, ['V_Axis']), angle
    return f


def loft(body, sections, name='Loft', ruled=False):
    """Loft through closed section sketches on parallel planes, in order (same kind of outline
    and the same number of segments in each rebuilds most reliably)."""
    f = body.newObject('PartDesign::AdditiveLoft', name)
    f.Profile, f.Sections, f.Ruled = sections[0], list(sections[1:]), ruled
    return f


def _layout_dims(o):
    """[(name, value)] of the sketch's named layout dimensions that no expression drives."""
    bound = {p.lstrip('.') for p, _ in o.ExpressionEngine}
    return [(c.Name, c.Value) for i, c in enumerate(o.Constraints)
            if c.Name and c.Type == 'Distance' and o.getConstruction(c.First)
            and not {f'Constraints[{i}]', f'Constraints.{c.Name}'} & bound]


def _same(a, b):
    return abs(a - b) <= 1e-6 * max(1.0, abs(a))


def follow(doc):
    """Bind each typed number that repeats a named length to that length, so that features that
    mate keep mating when a dimension is edited. Named lengths: the layout dimensions and pad
    lengths of earlier objects of the body. Typed numbers: the length of a pad or pocket, the
    offset of an 'XY' sketch, and an unnamed height from the origin in an 'XZ' or 'YZ' sketch
    (where a profile starts). A number that equals no named length but the difference or the
    sum of two follows that. Returns the bindings made, as text: read them, and where one is
    not what you mean, pass your own expression string instead of the number."""
    made = []
    for body in (o for o in doc.Objects if o.TypeId == 'PartDesign::Body'):
        known = []

        def bind(o, prop, value):
            e = None
            if value > EPS:
                two = [(a, va, b, vb) for a, va in known for b, vb in known if a != b]
                e = (next((e for e, v in known if _same(v, value)), None)
                     or next((f'{a} - {b}' for a, va, b, vb in two if _same(va - vb, value)), None)
                     or next((f'{a} + {b}' for a, va, b, vb in two if _same(va + vb, value)), None))
            if e:
                o.setExpression(prop, e)
                made.append(f'{o.Name}.{prop} follows {e}')

        for o in body.Group:
            bound = {p.lstrip('.') for p, _ in o.ExpressionEngine}
            if o.TypeId == 'Sketcher::SketchObject':
                on_xy = bool(o.AttachmentSupport) and o.AttachmentSupport[0][0].Role == 'XY_Plane'
                if on_xy and 'AttachmentOffset.Base.z' not in bound:
                    bind(o, 'AttachmentOffset.Base.z', o.AttachmentOffset.Base.z)
                for i, c in enumerate(o.Constraints):
                    if (not on_xy and c.Type == 'DistanceY' and c.First == -1 and not c.Name
                            and f'Constraints[{i}]' not in bound):
                        bind(o, f'Constraints[{i}]', c.Value)
                known += [(f'{o.Name}.Constraints.{n}', v) for n, v in _layout_dims(o)]
            elif o.TypeId in ('PartDesign::Pad', 'PartDesign::Pocket') and o.Type == 'Length':
                if 'Length' not in bound:
                    bind(o, 'Length', o.Length.Value)
                if o.TypeId == 'PartDesign::Pad':
                    known.append((f'{o.Name}.Length', o.Length.Value))
    return made


def _loose_dims(doc):
    """Named layout dimensions that drive nothing, and three that are two lengths (a = b + c)."""
    out, free = [], []
    exprs = [(o, e) for o in doc.Objects for _, e in o.ExpressionEngine]
    for o in (o for o in doc.Objects if o.TypeId == 'Sketcher::SketchObject'):
        for n, v in _layout_dims(o):
            free.append((f'{o.Name}.Constraints.{n}', v))
            pat = re.compile(rf'(?<![\w.])({o.Name}\.)?Constraints\.{n}(?!\w)')
            if not any(m.group(1) or src is o for src, e in exprs for m in pat.finditer(e)):
                out.append(f'{o.Name}.{n} drives nothing: no feature length, offset or expression '
                           f'follows it (use it, or remove it)')
    for a, va in free:
        for i, (b, vb) in enumerate(free):
            for c, vc in free[i + 1:]:
                if a not in (b, c) and _same(va, vb + vc):
                    out.append(f'{a} = {b} + {c}: three free dimensions for two lengths, an edit '
                               f'to one leaves a step or a blind hole (keep two, write the third '
                               f'as an expression of them where it is used)')
    return out


def problems(doc):
    """Recompute and list what is wrong: FreeCAD does not raise when a feature fails, the body
    silently keeps its last good shape. Also lists named layout dimensions that drive nothing.
    Returns [] when every object is valid, every sketch is fully constrained and every layout
    dimension is used."""
    doc.recompute()
    out = _loose_dims(doc)
    for o in doc.Objects:
        if 'Invalid' in o.State or not o.isValid():
            out.append(f'{o.Name}: failed ({o.getStatusString()})')
        if o.TypeId == 'Sketcher::SketchObject':
            if o.DoF or o.RedundantConstraints or o.ConflictingConstraints:
                out.append(f'{o.Name}: DoF {o.DoF} redundant {list(o.RedundantConstraints)} '
                           f'conflicting {list(o.ConflictingConstraints)}')
    return out


def save(doc, path):
    """Bind typed numbers that repeat a named length (`follow`), recompute, hide the sketches,
    save, and keep the document label (saveAs replaces it with the file name). Prints the
    bindings, the problems, the solid count, volume and world bounding box."""
    label = doc.Label
    for line in follow(doc):
        print(line)
    bad = problems(doc)
    for o in doc.Objects:
        if o.TypeId == 'Sketcher::SketchObject':
            o.Visibility = False
    doc.saveAs(path)
    doc.Label = label
    doc.save()
    for b in (o for o in doc.Objects if o.TypeId == 'PartDesign::Body'):
        sh, bb = b.Shape, b.Shape.BoundBox
        print(f'{b.Name}: solids {len(sh.Solids)} valid {sh.isValid()} faces {len(sh.Faces)} volume {sh.Volume:.3f} '
              f'bbox ({bb.XMin:.3f}, {bb.YMin:.3f}, {bb.ZMin:.3f}) .. ({bb.XMax:.3f}, {bb.YMax:.3f}, {bb.ZMax:.3f})')
    print('PROBLEMS: ' + '; '.join(bad) if bad else 'no failed feature, all sketches fully constrained, every layout dimension used')
    return bad
