# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Seeded generator of parametric parts: one part is a native PartDesign model (the reference
solution), the mesh exported from it in a random pose, size and resolution, and the wrong
models the grader must reject. Runs in the agent's image:

    GEN='{"family": "revolved", "seed": 1, "size": "train", "hard": false, "out": "DIR"}' freecadcmd gen.py

Writes DIR/reference-solution.FCStd, DIR/reference.obj.gz, DIR/expected.json (verifier only) and
DIR/controls/<name>.FCStd. The same arguments always give the same part.
"""
import gzip
import json
import math
import os
import random

import FreeCAD as App
import MeshPart
import Part
import Sketcher

V = App.Vector
# The characteristic length in mm of each size class: train and val share one range, test
# also draws from the two outside it.
SIZES = {'train': (20, 120), 'small': (4, 10), 'large': (300, 800)}
DIMENSIONAL = ('Distance', 'DistanceX', 'DistanceY', 'Radius', 'Diameter', 'Angle')


def plane(body, role):
    return next(f for f in body.Origin.OriginFeatures if f.Role == role)


class Sk:
    """A sketch in a body, with the few constraint helpers the families need. Coordinates are
    the sketch's own; (-1, 1) is its origin."""

    def __init__(self, body, name, role='XY_Plane', z=0.0):
        self.s = body.newObject('Sketcher::SketchObject', name)
        self.s.AttachmentSupport = [(plane(body, role), '')]
        self.s.MapMode = 'FlatFace'
        if z:
            self.s.AttachmentOffset = App.Placement(V(0, 0, z), App.Rotation())

    def con(self, *args, name=None):
        i = self.s.addConstraint(Sketcher.Constraint(*args))
        if name:
            self.s.renameConstraint(i, name)
        return i

    def poly(self, pts):
        """A closed polygon of axis-aligned edges: coincident corners, each edge horizontal or
        vertical. Returns the line indices; line i runs from pts[i] to pts[i + 1]."""
        n = len(pts)
        ids = [self.s.addGeometry(Part.LineSegment(V(*pts[i], 0), V(*pts[(i + 1) % n], 0)), False) for i in range(n)]
        for i in range(n):
            self.con('Coincident', ids[i], 2, ids[(i + 1) % n], 1)
            (x1, y1), (x2, y2) = pts[i], pts[(i + 1) % n]
            if abs(y1 - y2) < 1e-9:
                self.con('Horizontal', ids[i])
            elif abs(x1 - x2) < 1e-9:
                self.con('Vertical', ids[i])
        return ids

    def x(self, geo, pos, value, name=None):
        """The x of a point from the origin (positive)."""
        return self.con('DistanceX', -1, 1, geo, pos, value, name=name)

    def y(self, geo, pos, value, name=None):
        return self.con('DistanceY', -1, 1, geo, pos, value, name=name)

    def at(self, geo, pos, px, py, xname=None, yname=None):
        """Fix a point at (px, py) from the origin: on an axis when the coordinate is 0."""
        for value, axis, kind, name in ((px, -2, 'DistanceX', xname), (py, -1, 'DistanceY', yname)):
            if abs(value) < 1e-9:
                if not (geo, pos) == (-1, 1):
                    self.con('PointOnObject', geo, pos, axis)
            elif value > 0:
                self.con(kind, -1, 1, geo, pos, value, name=name)
            else:
                self.con(kind, geo, pos, -1, 1, -value, name=name)

    def rect(self, lx, ly, names=(None, None), centre=(0.0, 0.0)):
        """A rectangle sized by two named lengths: centred on the origin (symmetric about it),
        or placed by its lower-left corner."""
        cx, cy = centre
        ids = self.poly([(cx - lx / 2, cy - ly / 2), (cx + lx / 2, cy - ly / 2), (cx + lx / 2, cy + ly / 2), (cx - lx / 2, cy + ly / 2)])
        if cx == 0 and cy == 0:
            self.con('Symmetric', ids[0], 1, ids[2], 1, -1, 1)
        else:
            self.at(ids[0], 1, cx - lx / 2, cy - ly / 2)
        self.con('DistanceX', ids[0], 1, ids[0], 2, lx, name=names[0])
        self.con('DistanceY', ids[1], 1, ids[1], 2, ly, name=names[1])
        return ids

    def circle(self, cx, cy, d, name=None, xname=None, yname=None, like=None):
        """A circle by its named diameter (or equal to circle `like`), its centre placed from the origin."""
        g = self.s.addGeometry(Part.Circle(V(cx, cy, 0), V(0, 0, 1), d / 2), False)
        if like is None:
            self.con('Diameter', g, d, name=name)
        else:
            self.con('Equal', like, g)
        if cx == 0 and cy == 0:
            self.con('Coincident', g, 3, -1, 1)
        else:
            self.at(g, 3, cx, cy, xname, yname)
        return g

    def follow(self, constraint, expression):
        """A dimension that follows others: `expression` over <<Sketch>>.Constraints.Name."""
        self.s.setExpression(f'Constraints.{constraint}', expression)

    def parameter(self, value, name, at):
        """A named length on a construction line at x = `at` (outside the profile), for a feature
        length or another sketch to follow: a pad's height is then a dimension of the sketch."""
        g = self.s.addGeometry(Part.LineSegment(V(at, 0, 0), V(at, value, 0)), True)
        self.con('Vertical', g)
        self.con('PointOnObject', g, 1, -1)
        self.con('DistanceX', -1, 1, g, 1, at)
        self.con('DistanceY', g, 1, g, 2, value, name=name)

    def ref(self, name):
        return f'<<{self.s.Label}>>.Constraints.{name}'

    def lift(self, expression):
        """Keep the sketch's plane at a height that follows dimensions."""
        self.s.setExpression('AttachmentOffset.Base.z', expression)


def follow(obj, prop, sketch, name):
    obj.setExpression(prop, sketch.ref(name))


def feature(body, kind, name, sketch, **props):
    f = body.newObject(f'PartDesign::{kind}', name)
    f.Profile = sketch.s
    for k, v in props.items():
        setattr(f, k, v)
    return f


def rnd(value, L):
    """A designer's number: 0.1 mm steps for ordinary parts, finer for small ones."""
    step = 0.01 if L < 12 else 0.1 if L < 200 else 0.5
    return max(step, round(value / step) * step)


# ---------------------------------------------------------------- families
# Each family: params(rng, L, hard) -> dict of dimensions in mm, and build(body, P, variant),
# variant in None (the reference), 'missing' (one feature left out), 'alt' (another valid
# way to build the same part, when there is one).

def revolved_params(rng, L, hard):
    rf = L / 2
    r1 = rf * rng.uniform(0.45, 0.7)
    P = {'FlangeRadius': rf, 'HubRadius': r1, 'BoreRadius': r1 * rng.uniform(0.4, 0.65),
         'FlangeThickness': L * rng.uniform(0.12, 0.25), 'Height': L * rng.uniform(0.5, 1.1), 'steps': rng.choice([2, 3])}
    if P['steps'] == 3:
        P['NeckRadius'] = (P['BoreRadius'] + r1) / 2 if rng.random() < 0.5 else r1 * rng.uniform(0.78, 0.88)
        P['NeckRadius'] = max(P['NeckRadius'], P['BoreRadius'] * 1.25)
        P['HubHeight'] = P['FlangeThickness'] + (P['Height'] - P['FlangeThickness']) * rng.uniform(0.4, 0.6)
    if hard:
        P['holes'] = rng.choice([3, 4, 6])
        P['HoleDiameter'] = (rf - r1) * rng.uniform(0.45, 0.6)
        P['BoltCircleRadius'] = (rf + r1) / 2
        P['KeywayWidth'] = P['BoreRadius'] * rng.uniform(0.6, 0.8)
        P['KeywayDepth'] = P['BoreRadius'] * rng.uniform(1.4, 1.6)  # from the axis to the keyway's floor
    return P


def revolved_build(body, P, variant=None):
    r0, rf, r1, t, h = P['BoreRadius'], P['FlangeRadius'], P['HubRadius'], P['FlangeThickness'], P['Height']
    bore = variant != 'missing' or 'holes' in P  # a hard part leaves out its holes instead
    if variant == 'alt':  # pads and a pocket instead of one revolution
        a = Sk(body, 'FlangeSketch')
        a.circle(0, 0, 2 * rf, 'FlangeDiameter')
        a.parameter(t, 'FlangeThickness', rf * 1.2)
        follow(feature(body, 'Pad', 'Flange', a, Length=t), 'Length', a, 'FlangeThickness')
        b = Sk(body, 'HubSketch')
        b.circle(0, 0, 2 * r1, 'HubDiameter')
        top = P.get('HubHeight', h)
        b.parameter(top, 'HubHeight', rf * 1.2)
        follow(feature(body, 'Pad', 'Hub', b, Length=top), 'Length', b, 'HubHeight')
        if P['steps'] == 3:
            c = Sk(body, 'NeckSketch')
            c.circle(0, 0, 2 * P['NeckRadius'], 'NeckDiameter')
            c.parameter(h, 'Height', rf * 1.2)
            follow(feature(body, 'Pad', 'Neck', c, Length=h), 'Length', c, 'Height')
        d = Sk(body, 'BoreSketch')
        d.circle(0, 0, 2 * r0, 'BoreDiameter')
        feature(body, 'Pocket', 'Bore', d, Type='ThroughAll', Reversed=True)
    else:
        s = Sk(body, 'Profile', 'XZ_Plane')
        inner = r0 if bore else 0.0
        pts = [(inner, 0), (rf, 0), (rf, t), (r1, t)]
        pts += [(r1, P['HubHeight']), (P['NeckRadius'], P['HubHeight']), (P['NeckRadius'], h)] if P['steps'] == 3 else [(r1, h)]
        pts += [(inner, h)]
        ids = s.poly(pts)
        s.con('PointOnObject', ids[0], 1, -1)
        if bore:
            s.x(ids[0], 1, r0, 'BoreRadius')
        else:
            s.con('PointOnObject', ids[0], 1, -2)
        s.x(ids[1], 1, rf, 'FlangeRadius')
        s.y(ids[2], 1, t, 'FlangeThickness')
        s.x(ids[3], 1, r1, 'HubRadius')
        if P['steps'] == 3:
            s.y(ids[4], 1, P['HubHeight'], 'HubHeight')
            s.x(ids[5], 1, P['NeckRadius'], 'NeckRadius')
        s.y(ids[-1], 1, h, 'Height')
        feature(body, 'Revolution', 'Revolution', s, ReferenceAxis=(s.s, ['V_Axis']), Angle=360)
    if 'holes' in P:
        if variant != 'missing':
            k = Sk(body, 'HoleSketch')
            k.circle(P['BoltCircleRadius'], 0, P['HoleDiameter'], 'HoleDiameter', 'BoltCircleRadius')
            hole = feature(body, 'Pocket', 'Hole', k, Type='ThroughAll', Reversed=True)
            pattern = body.newObject('PartDesign::PolarPattern', 'BoltCircle')
            pattern.Originals = [hole]
            pattern.Axis = (plane(body, 'Z_Axis'), [''])
            pattern.Angle = 360
            pattern.Occurrences = P['holes']
            body.Tip = pattern
        w = Sk(body, 'KeywaySketch')
        kw, kd = P['KeywayWidth'], P['KeywayDepth']
        ids = w.poly([(-kw / 2, 0), (kw / 2, 0), (kw / 2, kd), (-kw / 2, kd)])
        w.con('Symmetric', ids[0], 1, ids[0], 2, -1, 1)
        w.con('DistanceX', ids[0], 1, ids[0], 2, kw, name='KeywayWidth')
        w.y(ids[2], 1, kd, 'KeywayDepth')
        feature(body, 'Pocket', 'Keyway', w, Type='ThroughAll', Reversed=True)


def four(sk, hx, hy, d, name, xname, yname):
    """Four equal circles at (+-hx, +-hy), or two at (+-hx, 0) when hy is 0."""
    c1 = sk.circle(hx, hy, d, name, xname, yname)
    g = sk.s.addGeometry(Part.Circle(V(-hx, -hy, 0), V(0, 0, 1), d / 2), False)
    sk.con('Equal', c1, g)
    sk.con('Symmetric', c1, 3, g, 3, -1, 1)
    if hy:
        g2 = sk.s.addGeometry(Part.Circle(V(-hx, hy, 0), V(0, 0, 1), d / 2), False)
        sk.con('Equal', c1, g2)
        sk.con('Symmetric', c1, 3, g2, 3, -2)
        g4 = sk.s.addGeometry(Part.Circle(V(hx, -hy, 0), V(0, 0, 1), d / 2), False)
        sk.con('Equal', c1, g4)
        sk.con('Symmetric', g2, 3, g4, 3, -1, 1)


def prismatic_params(rng, L, hard):
    if not hard:
        W = L * rng.uniform(0.5, 0.8)
        T = L * rng.uniform(0.18, 0.3)
        return {'Length': L, 'Width': W, 'Thickness': T, 'PocketLength': L * rng.uniform(0.3, 0.45), 'PocketWidth': W * rng.uniform(0.4, 0.6),
                'PocketDepth': T * rng.uniform(0.55, 0.75), 'HoleDiameter': L * rng.uniform(0.08, 0.12), 'HoleOffsetX': L * rng.uniform(0.36, 0.4),
                'four': rng.random() < 0.5, 'HoleOffsetY': W / 2 - L * 0.1}
    Ls = L * rng.uniform(0.35, 0.45)
    low = L - Ls
    T1 = L * rng.uniform(0.12, 0.18)
    W = L * rng.uniform(0.45, 0.65)
    return {'Length': L, 'Width': W, 'BaseThickness': T1, 'StepLength': Ls, 'StepHeight': T1 + L * rng.uniform(0.15, 0.25),
            'BossDiameter': low * rng.uniform(0.28, 0.38), 'BossHeight': L * rng.uniform(0.1, 0.18), 'BossOffset': Ls + low * 0.5,
            'RibLength': low * rng.uniform(0.2, 0.3), 'RibHeight': L * rng.uniform(0.1, 0.14), 'RibThickness': W * rng.uniform(0.1, 0.15),
            'SlotWidth': Ls * rng.uniform(0.3, 0.4), 'SlotLength': W * rng.uniform(0.4, 0.6),
            'HoleDiameter': low * rng.uniform(0.12, 0.16), 'HoleOffset': Ls + low * 0.86, 'HoleSpacing': W * 0.3}


def prismatic_build(body, P, variant=None):
    if variant == 'alt':
        raise NotImplementedError('no alternative construction for this family')
    L, W = P['Length'], P['Width']
    if 'Thickness' in P:
        T = P['Thickness']
        a = Sk(body, 'Plate')
        a.rect(L, W, ('Length', 'Width'))
        a.parameter(T, 'Thickness', L * 0.7)
        follow(feature(body, 'Pad', 'Pad', a, Length=T), 'Length', a, 'Thickness')
        if variant != 'missing':
            b = Sk(body, 'PocketSketch', z=T)
            b.lift(a.ref('Thickness'))
            b.rect(P['PocketLength'], P['PocketWidth'], ('PocketLength', 'PocketWidth'))
            b.parameter(P['PocketDepth'], 'PocketDepth', L * 0.7)
            follow(feature(body, 'Pocket', 'Pocket', b, Length=P['PocketDepth']), 'Length', b, 'PocketDepth')
        c = Sk(body, 'HoleSketch')
        four(c, P['HoleOffsetX'], P['HoleOffsetY'] if P['four'] else 0.0, P['HoleDiameter'], 'HoleDiameter', 'HoleOffsetX', 'HoleOffsetY')
        feature(body, 'Pocket', 'Holes', c, Type='ThroughAll', Reversed=True)
        return
    T1, Ls, T2 = P['BaseThickness'], P['StepLength'], P['StepHeight']
    a = Sk(body, 'Profile', 'XZ_Plane')
    ids = a.poly([(0, 0), (L, 0), (L, T1), (Ls, T1), (Ls, T2), (0, T2)])
    a.con('Coincident', ids[0], 1, -1, 1)
    a.x(ids[1], 1, L, 'Length')
    a.y(ids[2], 1, T1, 'BaseThickness')
    a.x(ids[3], 1, Ls, 'StepLength')
    a.y(ids[4], 1, T2, 'StepHeight')
    a.parameter(W, 'Width', L * 1.2)
    base = feature(body, 'Pad', 'Block', a, Length=W)
    follow(base, 'Length', a, 'Width')
    body.Document.recompute()
    box = base.Shape.BoundBox  # which way the pad went along y
    side = 1 if box.YMax > 1e-6 else -1
    mid = side * W / 2
    r = Sk(body, 'RibSketch', 'XZ_Plane')
    ids = r.poly([(Ls, T1), (Ls + P['RibLength'], T1), (Ls, T1 + P['RibHeight'])])
    r.at(ids[0], 1, Ls, T1)
    r.con('DistanceX', ids[0], 1, ids[0], 2, P['RibLength'], name='RibLength')
    r.con('DistanceY', ids[2], 2, ids[2], 1, P['RibHeight'], name='RibHeight')
    r.parameter(P['RibThickness'], 'RibThickness', L * 1.2)
    follow(feature(body, 'Pad', 'Rib', r, Length=P['RibThickness']), 'Length', r, 'RibThickness')
    b = Sk(body, 'BossSketch', z=T1)
    b.lift(a.ref('BaseThickness'))
    b.circle(P['BossOffset'], mid, P['BossDiameter'], 'BossDiameter', 'BossOffset')
    b.parameter(P['BossHeight'], 'BossHeight', L * 1.2)
    follow(feature(body, 'Pad', 'Boss', b, Length=P['BossHeight']), 'Length', b, 'BossHeight')
    if variant != 'missing':
        c = Sk(body, 'SlotSketch')
        c.rect(P['SlotWidth'], P['SlotLength'], ('SlotWidth', 'SlotLength'), centre=(Ls / 2, mid))
        feature(body, 'Pocket', 'Slot', c, Type='ThroughAll', Reversed=True)
    d = Sk(body, 'HoleSketch')
    c1 = d.circle(P['HoleOffset'], mid + P['HoleSpacing'], P['HoleDiameter'], 'HoleDiameter', 'HoleOffset')
    d.circle(P['HoleOffset'], mid - P['HoleSpacing'], P['HoleDiameter'], like=c1)
    feature(body, 'Pocket', 'Holes', d, Type='ThroughAll', Reversed=True)


def shell_params(rng, L, hard):
    W = L * rng.uniform(0.5, 0.9)
    P = {'Length': L, 'Width': W, 'Height': L * rng.uniform(0.3, 0.7), 'WallThickness': L * rng.uniform(0.04, 0.07),
         'FloorThickness': L * rng.uniform(0.05, 0.1), 'round': (not hard) and rng.random() < 0.35}
    if hard:
        P['Height'] = L * rng.uniform(0.4, 0.7)
        P.update(BossDiameter=L * rng.uniform(0.1, 0.14), BossHeight=(P['Height'] - P['FloorThickness']) * rng.uniform(0.5, 0.75),
                 OpeningWidth=L * rng.uniform(0.25, 0.4), OpeningHeight=(P['Height'] - P['FloorThickness']) * rng.uniform(0.4, 0.55))
    return P


def shell_build(body, P, variant=None):
    if variant == 'alt':
        raise NotImplementedError('no alternative construction for this family')
    L, W, H, w, f = P['Length'], P['Width'], P['Height'], P['WallThickness'], P['FloorThickness']
    a = Sk(body, 'Outer')
    if P['round']:
        a.circle(0, 0, L, 'Diameter')
    else:
        a.rect(L, W, ('Length', 'Width'))
    for i, name in enumerate(('Height', 'WallThickness', 'FloorThickness')):
        a.parameter(P[name], name, L * (0.7 + 0.1 * i))
    follow(feature(body, 'Pad', 'Body', a, Length=H), 'Length', a, 'Height')
    cavity = variant != 'missing' or 'BossDiameter' in P  # a hard part leaves out its side opening instead
    if cavity:
        b = Sk(body, 'Cavity', z=H)
        b.lift(a.ref('Height'))
        if P['round']:
            b.circle(0, 0, L - 2 * w, 'InnerDiameter')
            b.follow('InnerDiameter', f"{a.ref('Diameter')} - 2 * {a.ref('WallThickness')}")
        else:
            b.rect(L - 2 * w, W - 2 * w, ('InnerLength', 'InnerWidth'))
            b.follow('InnerLength', f"{a.ref('Length')} - 2 * {a.ref('WallThickness')}")
            b.follow('InnerWidth', f"{a.ref('Width')} - 2 * {a.ref('WallThickness')}")
        pocket = feature(body, 'Pocket', 'Hollow', b, Length=H - f)
        pocket.setExpression('Length', f"{a.ref('Height')} - {a.ref('FloorThickness')}")
    if 'BossDiameter' in P:
        d = P['BossDiameter']
        c = Sk(body, 'BossSketch', z=f)
        c.lift(a.ref('FloorThickness'))
        four(c, L / 2 - w - 0.3 * d, W / 2 - w - 0.3 * d, d, 'BossDiameter', 'BossOffsetX', 'BossOffsetY')
        c.parameter(P['BossHeight'], 'BossHeight', L * 0.7)
        follow(feature(body, 'Pad', 'Bosses', c, Length=P['BossHeight']), 'Length', c, 'BossHeight')
        if variant != 'missing':
            o = Sk(body, 'OpeningSketch', 'XZ_Plane')
            oh = P['OpeningHeight']
            o.rect(P['OpeningWidth'], oh, ('OpeningWidth', 'OpeningHeight'), centre=(0.0, f + (H - f) * 0.5))
            feature(body, 'Pocket', 'Opening', o, Type='ThroughAll')


def lofted_params(rng, L, hard):
    kind = rng.choice(['rect', 'rect', 'round'])
    B = L * rng.uniform(0.55, 0.9)
    P = {'kind': kind, 'BaseLength': L, 'BaseWidth': B, 'TopLength': L * rng.uniform(0.4, 0.65), 'TopWidth': B * rng.uniform(0.4, 0.65),
         'Height': L * rng.uniform(0.5, 1.0)}
    if hard:
        P.update(FlangeLength=L * rng.uniform(1.3, 1.5), FlangeWidth=B * rng.uniform(1.3, 1.5), FlangeThickness=L * rng.uniform(0.1, 0.16),
                 BoreDiameter=min(P['TopLength'], P['TopWidth'] if kind == 'rect' else P['TopLength']) * rng.uniform(0.45, 0.6))
    return P


def lofted_build(body, P, variant=None):
    if variant == 'alt':
        raise NotImplementedError('no alternative construction for this family')
    A, B, H, round_ = P['BaseLength'], P['BaseWidth'], P['Height'], P['kind'] == 'round'
    taper = variant != 'missing' or 'FlangeThickness' in P  # a hard part leaves out its bore instead
    a2, b2 = (P['TopLength'], P['TopWidth']) if taper else (A, B)
    tf = P.get('FlangeThickness', 0.0)
    if tf:
        fl = Sk(body, 'FlangeSketch')
        fl.rect(P['FlangeLength'], P['FlangeWidth'], ('FlangeLength', 'FlangeWidth'))
        fl.parameter(tf, 'FlangeThickness', P['FlangeLength'] * 0.7)
        follow(feature(body, 'Pad', 'Flange', fl, Length=tf), 'Length', fl, 'FlangeThickness')
    base = Sk(body, 'BaseSection', z=tf)
    top = Sk(body, 'TopSection', z=tf + H)
    if round_:
        base.circle(0, 0, A, 'BaseDiameter')
        top.circle(0, 0, a2, 'TopDiameter')
    else:
        base.rect(A, B, ('BaseLength', 'BaseWidth'))
        top.rect(a2, b2, ('TopLength', 'TopWidth'))
    base.parameter(H, 'Height', A * 0.7)
    if tf:
        base.lift(fl.ref('FlangeThickness'))
        top.lift(f"{fl.ref('FlangeThickness')} + {base.ref('Height')}")
    else:
        top.lift(base.ref('Height'))
    loft = feature(body, 'AdditiveLoft', 'Loft', base, Ruled=True)
    loft.Sections = [top.s]
    if tf and variant != 'missing':
        c = Sk(body, 'BoreSketch')
        c.circle(0, 0, P['BoreDiameter'], 'BoreDiameter')
        feature(body, 'Pocket', 'Bore', c, Type='ThroughAll', Reversed=True)


def swept_params(rng, L, hard):
    D = L * rng.uniform(0.15, 0.25)
    return {'Diameter': D, 'tube': rng.random() < 0.5, 'WallThickness': D * rng.uniform(0.12, 0.2), 'BendRadius': D * rng.uniform(1.2, 2.0),
            'LegLength': L * rng.uniform(0.3, 0.6), 'ArmLength': L * rng.uniform(0.3, 0.6)}


def swept_build(body, P, variant=None):
    if variant == 'alt':
        raise NotImplementedError('no alternative construction for this family')
    D, R, l1, l2 = P['Diameter'], P['BendRadius'], P['LegLength'], P['ArmLength']
    a = Sk(body, 'Section')
    a.circle(0, 0, D, 'Diameter')
    if P['tube']:
        a.parameter(P['WallThickness'], 'WallThickness', D)
        a.circle(0, 0, D - 2 * P['WallThickness'], 'InnerDiameter')
        a.follow('InnerDiameter', f"{a.ref('Diameter')} - 2 * {a.ref('WallThickness')}")
    p = Sk(body, 'Path', 'XZ_Plane')
    leg = p.s.addGeometry(Part.LineSegment(V(0, 0, 0), V(0, l1, 0)), False)
    p.con('Coincident', leg, 1, -1, 1)
    p.con('Vertical', leg)
    p.con('DistanceY', leg, 1, leg, 2, l1, name='LegLength')
    arc = p.s.addGeometry(Part.ArcOfCircle(Part.Circle(V(R, l1, 0), V(0, 0, 1), R), math.pi / 2, math.pi), False)
    p.con('Tangent', leg, 2, arc, 2)
    p.con('Radius', arc, R, name='BendRadius')
    edges = ['Edge1', 'Edge2']
    if variant != 'missing':  # the wrong model stops at the bend
        arm = p.s.addGeometry(Part.LineSegment(V(R, l1 + R, 0), V(R + l2, l1 + R, 0)), False)
        p.con('Tangent', arm, 1, arc, 1)
        p.con('Horizontal', arm)
        p.con('DistanceX', arm, 1, arm, 2, l2, name='ArmLength')
        edges.append('Edge3')
    else:
        p.con('Vertical', arc, 3, arc, 1)
    pipe = feature(body, 'AdditivePipe', 'Sweep', a)
    pipe.Spine = (p.s, edges)


FAMILIES = {'revolved': (revolved_params, revolved_build), 'prismatic': (prismatic_params, prismatic_build),
            'shell': (shell_params, shell_build), 'lofted': (lofted_params, lofted_build), 'swept': (swept_params, swept_build)}


# ---------------------------------------------------------------- one part
def pose(rng, L):
    """A random pose: half the parts are turned by quarter turns only, half freely."""
    if rng.random() < 0.5:
        kind, rot = 'aligned', App.Rotation(*rng.choice([(y, p, r) for y in (0, 90, 180, 270) for p in (0, 90, 270) for r in (0, 90, 180, 270)]))
    else:
        q = [rng.gauss(0, 1) for _ in range(4)]
        n = math.sqrt(sum(c * c for c in q))
        kind, rot = 'free', App.Rotation(*[c / n for c in q])
    return kind, App.Placement(V(*[rnd(rng.uniform(-1.5, 1.5) * L, L) for _ in range(3)]), rot)


def new_body():
    doc = App.newDocument('Model')
    return doc, doc.addObject('PartDesign::Body', 'Body')


def finish(doc, body, path, placement=None):
    """Put the body in its pose, recompute, hide everything but the body and its tip (one
    visible object), check and save."""
    if placement is not None:
        body.Placement = placement
    doc.recompute()
    bad = [o.Name for o in doc.Objects if 'Invalid' in o.State or not o.isValid()]
    shape = body.Shape
    if bad or shape.isNull() or len(shape.Solids) != 1 or not shape.isValid():
        raise RuntimeError(f'{path}: not one valid solid (invalid objects {bad})')
    try:
        shape.check(True)
    except ValueError as e:  # a finding about continuity alone (a fillet on a freeform face) is not a defect
        if any('GeomAbs_C0' not in line for line in str(e).splitlines() if line.startswith('Error in')):
            raise
    for o in doc.Objects:
        o.Visibility = o in (body, body.Tip)
    doc.saveAs(path)
    return shape


def sketches(body):
    return [o for o in body.Group if o.isDerivedFrom('Sketcher::SketchObject')]


def freeze(body):
    """Drop every expression, keeping the values (before a control edits constraints)."""
    for o in body.Group:
        for prop, _ in list(o.ExpressionEngine):
            o.setExpression(prop, None)


def write_obj(shape, path, deflection, angular):
    mesh = MeshPart.meshFromShape(Shape=shape, LinearDeflection=deflection, AngularDeflection=angular, Relative=False)
    points, facets = mesh.Topology
    lines = [f'v {p.x:.6f} {p.y:.6f} {p.z:.6f}' for p in points] + [f'f {a + 1} {b + 1} {c + 1}' for a, b, c in facets]
    with open(path, 'wb') as raw, gzip.GzipFile(fileobj=raw, mode='wb', mtime=0, filename='') as f:
        f.write(('\n'.join(lines) + '\n').encode())
    return len(points), len(facets)


def slices(shape, placement, path, n=18):
    """The stack-of-slices model: n pads, each from the part's cross-section traced as a
    polygon, in the part's own frame."""
    local = shape.copy()
    local.Placement = App.Placement()
    box = local.BoundBox
    doc, body = new_body()
    dz = box.ZLength / n
    for i in range(n):
        wires = local.slice(V(0, 0, 1), box.ZMin + (i + 0.5) * dz)
        if not wires:
            continue
        s = body.newObject('Sketcher::SketchObject', f'Slice{i}')
        s.AttachmentSupport = [(plane(body, 'XY_Plane'), '')]
        s.MapMode = 'FlatFace'
        s.AttachmentOffset = App.Placement(V(0, 0, box.ZMin + i * dz), App.Rotation())
        for wire in wires:
            pts = wire.discretize(Number=max(8, min(48, int(wire.Length / (box.DiagonalLength * 0.03)))))
            if (pts[0] - pts[-1]).Length > 1e-6:
                pts.append(pts[0])
            for a, b in zip(pts, pts[1:]):
                s.addGeometry(Part.LineSegment(V(a.x, a.y, 0), V(b.x, b.y, 0)), False)
        pad = body.newObject('PartDesign::Pad', f'Pad{i}')
        pad.Profile = s
        pad.Length = dz
        doc.recompute()
        if 'Invalid' in pad.State or not pad.isValid():  # a section that cannot be padded is left out
            body.Tip = pad.BaseFeature
            doc.removeObject(pad.Name)
            doc.removeObject(s.Name)
    return finish(doc, body, path, placement)


def main():
    App.ParamGet('User parameter:BaseApp/Preferences/Document').SetBool('CreateBackupFiles', False)
    a = json.loads(os.environ['GEN'])
    family, size, hard, out = a['family'], a.get('size', 'train'), bool(a.get('hard')), a['out']
    os.makedirs(f'{out}/controls', exist_ok=True)
    reference = f'{out}/reference-solution.FCStd'
    expected = {'family': family, 'size': size, 'hard': hard}
    if family == 'handmade':  # a part someone drew: its own mesh and reference solution, read as they are
        doc = App.openDocument(reference)
        doc.recompute()
        bodies = [o for o in doc.Objects if o.TypeId == 'PartDesign::Body']
        body = next((o for o in bodies if o.Visibility), bodies[0])
        shape, placement, build = body.Shape.copy(), body.Placement, None
    else:
        rng = random.Random(f"{family}/{a['seed']}/{size}/{hard}")
        low, high = SIZES[size]
        L = math.exp(rng.uniform(math.log(low), math.log(high)))
        params, build = FAMILIES[family]
        P = {k: (round(rnd(v, L), 3) if isinstance(v, float) else v) for k, v in params(rng, L, hard).items()}
        kind, placement = pose(rng, L)
        doc, body = new_body()
        build(body, P)
        shape = finish(doc, body, reference, placement)
        diagonal = shape.BoundBox.DiagonalLength
        deflection = diagonal * rng.uniform(0.001, 0.004)
        n_points, n_facets = write_obj(shape, f'{out}/reference.obj.gz', deflection, rng.uniform(0.15, 0.35))
        expected.update(seed=a['seed'], pose=kind, L=round(L, 3), parameters=P,
                        mesh={'points': n_points, 'facets': n_facets, 'deflection': deflection})
    features = [o for o in body.Group if o.isDerivedFrom('PartDesign::Feature')]
    expected.update(volume=shape.Volume, faces=len(shape.Faces), features=len(features),
                    sketches=len(sketches(body)), geometry=sum(len(s.Geometry) for s in sketches(body)))
    with open(f'{out}/expected.json', 'w') as f:
        json.dump(expected, f, indent=1)
    body_name = body.Name
    App.closeDocument(doc.Name)

    def control(name, edit=None, variant=None):
        """A wrong (or alternative) model: the family built another way, or the reference edited."""
        try:
            if variant:
                doc, body = new_body()
                build(body, P, variant)
                finish(doc, body, f'{out}/controls/{name}.FCStd', placement)
            else:
                doc = App.openDocument(reference)
                body = doc.getObject(body_name)
                edit(doc, body)
                finish(doc, body, f'{out}/controls/{name}.FCStd')
            App.closeDocument(doc.Name)
        except Exception as e:  # a control that cannot be built is reported, not hidden
            print(f'CONTROL {name} not built: {e}')

    if build:
        control('missing-feature', variant='missing')
        control('alternative', variant='alt')
    else:
        def cut(doc, body):  # the last sketch-based feature left out, with any fillet made on it
            features = [o for o in body.Group if o.isDerivedFrom('PartDesign::Feature')]
            while features:
                last = features.pop()
                sketch_based = hasattr(last, 'Profile')
                body.Tip = last.BaseFeature
                doc.removeObject(last.Name)
                if sketch_based:
                    break
        control('missing-feature', cut)

    def dead(doc, body):  # one named dimension still drives; the others are names on nothing
        freeze(body)
        kept = False
        for s in sketches(body):
            for i, c in enumerate(s.Constraints):
                if c.Name:
                    if kept:
                        s.renameConstraint(i, '')
                    kept = True
        s = sketches(body)[0]
        far = shape.BoundBox.DiagonalLength * 3
        for j, name in enumerate(('DeadWidth', 'DeadDepth', 'DeadWallThickness')):
            g = s.addGeometry(Part.LineSegment(V(far, far + j, 0), V(far + 1 + j, far + j, 0)), True)
            s.renameConstraint(s.addConstraint(Sketcher.Constraint('Distance', g, 1 + j)), name)
    control('dead-dimensions', dead)

    def block(doc, body):  # every profile pinned in place, no dimension left
        freeze(body)
        for s in sketches(body):
            for i in reversed(range(len(s.Constraints))):
                s.delConstraint(i)
            for g in range(len(s.Geometry)):
                s.addConstraint(Sketcher.Constraint('Block', g))
    control('block-pinned', block)

    try:  # the right shape with no tree at all, alone and wrapped in a body
        for name, wrap in (('scripted-shape', False), ('wrapped-shape', True)):
            doc = App.newDocument('Model')
            solid = doc.addObject('Part::Feature', 'Solid')
            solid.Shape = shape
            if wrap:
                local = shape.copy()
                local.Placement = App.Placement()
                solid.Shape = local
                wrapper = doc.addObject('PartDesign::Body', 'Body')
                wrapper.Placement = placement
                wrapper.BaseFeature = solid
                doc.recompute()
                solid.Visibility = False
            doc.recompute()
            doc.saveAs(f'{out}/controls/{name}.FCStd')
            App.closeDocument(doc.Name)
    except Exception as e:
        print(f'CONTROL scripted not built: {e}')
    try:
        slices(shape, placement, f'{out}/controls/slice-stack.FCStd')
    except Exception as e:
        print(f'CONTROL slice-stack not built: {e}')
    try:  # the reference solution with every expression replaced by its value: nothing follows a dimension
        doc = App.openDocument(reference)
        bound = [(o, path) for o in doc.Objects for path, _ in o.ExpressionEngine]
        for o, path in bound:
            o.setExpression(path, None)
        doc.recompute()
        if bound:
            doc.saveAs(f'{out}/controls/detached.FCStd')
        App.closeDocument(doc.Name)
    except Exception as e:
        print(f'CONTROL detached not built: {e}')
    print(f'GENERATED {out}: {family} {json.dumps({k: v for k, v in expected.items() if k in ("seed", "size", "hard", "pose", "L", "faces", "features")})}')


main()
