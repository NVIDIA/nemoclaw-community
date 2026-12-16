# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""The grader: one saved FreeCAD model against the task's mesh, from the file alone.

    MODEL=/app/model.FCStd TESTS=/tests OUT=/logs/verifier freecadcmd check.py

Reads TESTS/reference.obj.gz and TESTS/expected.json (the reference solution's face, feature
and sketch counts). Writes OUT/results (one `<check><TAB>PASS|FAIL` line per check, always
all of them), OUT/reward.txt (in [0, 1], 1 only when every check passes), OUT/metrics.json
(numbers: iou, surface deviation, counts) and OUT/check.log (why each check failed).
Deterministic: no model, no network, no randomness.
"""
import gzip
import json
import math
import os
import time
import traceback

import FreeCAD as App
import MeshPart
import numpy as np
from scipy.spatial import cKDTree

MODEL = os.environ.get('MODEL', '/app/model.FCStd')
TESTS = os.environ.get('TESTS', '/tests')
OUT = os.environ.get('OUT', '/logs/verifier')

# The bar (ETHOS, Success Criteria).
IOU_MIN = 0.9
# The farthest any point of either surface may be from the other, as a share of the mesh's
# bounding-box diagonal: a left-out hole or boss, a bulge or a notch is farther than this.
SURFACE_MAX = 0.02
# Compact: at most this many times the reference solution's count, plus a small allowance.
FACES, FEATURES, GEOMETRY = (2, 4), (2, 2), (3, 8)
# The reward's weights, in the order of the ETHOS trade-offs: a valid solid, a sketch-driven
# tree, editable dimensions, then fidelity. They sum to 1.
WEIGHTS = {'valid': 0.20, 'sketch_tree': 0.25, 'editable': 0.25, 'compact': 0.05, 'surface_match': 0.10, 'iou': 0.15}
CHECKS = list(WEIGHTS)
SWEEP_S = 100  # the dimension sweep ends this long after the start: grade.sh stops the grader at 280 s
SWEEP_END = time.time() + SWEEP_S

SKETCH_BASED = {'PartDesign::Pad', 'PartDesign::Pocket', 'PartDesign::Revolution', 'PartDesign::Groove',
                'PartDesign::AdditiveLoft', 'PartDesign::SubtractiveLoft', 'PartDesign::AdditivePipe',
                'PartDesign::SubtractivePipe', 'PartDesign::AdditiveHelix', 'PartDesign::SubtractiveHelix',
                'PartDesign::Hole'}
ADDITIVE = {'PartDesign::Pad', 'PartDesign::Revolution', 'PartDesign::AdditiveLoft', 'PartDesign::AdditivePipe',
            'PartDesign::AdditiveHelix'}
# Features that reshape or repeat sketch-based ones.
DERIVED = {'PartDesign::Fillet', 'PartDesign::Chamfer', 'PartDesign::Draft', 'PartDesign::Thickness',
           'PartDesign::Mirrored', 'PartDesign::LinearPattern', 'PartDesign::PolarPattern', 'PartDesign::MultiTransform'}
DIMENSIONAL = {'Distance', 'DistanceX', 'DistanceY', 'Radius', 'Diameter', 'Angle'}

log_lines = []


def log(*parts):
    log_lines.append(' '.join(str(p) for p in parts))


# ---------------------------------------------------------------- geometry
def read_obj(path):
    points, faces = [], []
    opener = gzip.open if path.endswith('.gz') else open
    with opener(path, 'rt') as f:
        for line in f:
            if line.startswith('v '):
                points.append([float(x) for x in line.split()[1:4]])
            elif line.startswith('f '):
                ids = [int(t.split('/')[0]) - 1 for t in line.split()[1:]]
                faces += [[ids[0], ids[i], ids[i + 1]] for i in range(1, len(ids) - 1)]
    return np.array(points), np.array(faces, dtype=np.int64)


def tessellate(shape, diagonal):
    mesh = MeshPart.meshFromShape(Shape=shape, LinearDeflection=diagonal * 0.0005, AngularDeflection=0.1, Relative=False)
    points, facets = mesh.Topology
    return np.array([[p.x, p.y, p.z] for p in points]), np.array(facets, dtype=np.int64)


def surface_samples(P, T, step):
    """Points on a mesh's surface no farther apart than `step`: each triangle's corners and
    a regular grid inside it."""
    A, B, C = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    longest = np.maximum.reduce([np.linalg.norm(A - B, axis=1), np.linalg.norm(B - C, axis=1), np.linalg.norm(C - A, axis=1)])
    n = np.minimum(np.ceil(longest / step).astype(int), 400)
    out = [P]
    for k in np.unique(n):
        if k < 2:
            continue
        sel = n == k
        i, j = np.meshgrid(np.arange(k + 1), np.arange(k + 1), indexing='ij')
        keep = i + j <= k
        u, v = i[keep] / k, j[keep] / k
        pts = A[sel][:, None, :] * (1 - u - v)[None, :, None] + B[sel][:, None, :] * u[None, :, None] + C[sel][:, None, :] * v[None, :, None]
        out.append(pts.reshape(-1, 3))
    pts = np.concatenate(out)
    # One point per place: corners and shared edges are sampled by every triangle that has them.
    cells = np.round((pts - pts.min(axis=0)) / (step / 8)).astype(np.int64)
    _, first = np.unique(cells[:, 0] * 4_000_000_000_000 + cells[:, 1] * 2_000_000 + cells[:, 2], return_index=True)
    return pts[np.sort(first)]


def occupancy(P, T, origin, cell, shape):
    """Which points of a regular grid are inside a closed mesh: each grid line along z is
    cut by the triangles above it, and a point is inside when an odd number of cuts lie below."""
    nx, ny, nz = shape
    A, B, C = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]
    xy = np.stack([A[:, :2], B[:, :2], C[:, :2]], axis=1)
    lo = np.ceil((xy.min(axis=1) - origin[:2]) / cell[:2] - 0.5).astype(int)
    hi = np.floor((xy.max(axis=1) - origin[:2]) / cell[:2] - 0.5).astype(int)
    lo, hi = np.maximum(lo, 0), np.minimum(hi, [nx - 1, ny - 1])
    span = hi - lo + 1
    counts = np.zeros((nx, ny, nz + 1), dtype=np.int32)
    ok = (span > 0).all(axis=1)
    size = np.where(ok, 2 ** np.ceil(np.log2(np.maximum(span.max(axis=1), 1))).astype(int), 0)
    for s in np.unique(size[ok]):
        ids = np.nonzero(ok & (size == s))[0]
        for start in range(0, len(ids), max(1, 2_000_000 // (s * s))):
            t = ids[start:start + max(1, 2_000_000 // (s * s))]
            ix = lo[t, 0][:, None, None] + np.arange(s)[None, :, None] + np.zeros((1, 1, s), dtype=int)
            iy = lo[t, 1][:, None, None] + np.arange(s)[None, None, :] + np.zeros((1, s, 1), dtype=int)
            px, py = origin[0] + (ix + 0.5) * cell[0], origin[1] + (iy + 0.5) * cell[1]
            a, b, c = A[t][:, None, None, :], B[t][:, None, None, :], C[t][:, None, None, :]
            den = (b[..., 1] - c[..., 1]) * (a[..., 0] - c[..., 0]) + (c[..., 0] - b[..., 0]) * (a[..., 1] - c[..., 1])
            with np.errstate(divide='ignore', invalid='ignore'):
                l1 = ((b[..., 1] - c[..., 1]) * (px - c[..., 0]) + (c[..., 0] - b[..., 0]) * (py - c[..., 1])) / den
                l2 = ((c[..., 1] - a[..., 1]) * (px - c[..., 0]) + (a[..., 0] - c[..., 0]) * (py - c[..., 1])) / den
            l3 = 1 - l1 - l2
            inside = (np.abs(den) > 1e-12) & (l1 >= 0) & (l2 >= 0) & (l3 >= 0) & (ix < nx) & (iy < ny)
            z = l1 * a[..., 2] + l2 * b[..., 2] + l3 * c[..., 2]
            k = np.clip(np.ceil((z[inside] - origin[2]) / cell[2] - 0.5).astype(int), 0, nz)
            np.add.at(counts, (ix[inside], iy[inside], k), 1)
    return (np.cumsum(counts, axis=2)[:, :, :nz] % 2).astype(bool)


def fidelity(shape, P, T):
    """IoU and the largest surface deviation (as a share of the mesh's diagonal) between the
    model and the reference mesh, in the mesh's own position."""
    low, high = P.min(axis=0), P.max(axis=0)
    diagonal = float(np.linalg.norm(high - low))
    box = shape.BoundBox
    mlow, mhigh = np.array([box.XMin, box.YMin, box.ZMin]), np.array([box.XMax, box.YMax, box.ZMax])
    if (mlow > high).any() or (mhigh < low).any() or box.DiagonalLength > 20 * diagonal:
        # Nowhere near the mesh, or far larger: no overlap to measure.
        return 0.0, float(max(np.abs(mlow - low).max(), np.abs(mhigh - high).max()) / diagonal), diagonal
    MP, MT = tessellate(shape, diagonal)
    lo, hi = np.minimum(low, MP.min(axis=0)), np.maximum(high, MP.max(axis=0))
    extent = np.maximum(hi - lo, 1e-9)
    voxel = extent.max() / 200
    n = np.clip(np.ceil(extent / voxel).astype(int), 48, 200)
    # Grid lines a fixed irrational fraction off the box, so none runs along a mesh edge.
    cell = extent * 1.0001 / n
    origin = lo - extent * 0.0000618
    a, b = occupancy(P, T, origin, cell, n), occupancy(MP, MT, origin, cell, n)
    union = np.logical_or(a, b).sum()
    iou = float(np.logical_and(a, b).sum() / union) if union else 0.0
    step = diagonal * 0.004
    ref, mod = surface_samples(P, T, step), surface_samples(MP, MT, step)
    d1, _ = cKDTree(mod, balanced_tree=False).query(ref, workers=-1)
    d2, _ = cKDTree(ref, balanced_tree=False).query(mod, workers=-1)
    return iou, float(max(d1.max(), d2.max()) / diagonal), diagonal


# ---------------------------------------------------------------- the document
def invalid(doc):
    return [o.Name for o in doc.Objects if 'Invalid' in o.State or not o.isValid()]


def one_solid(shape):
    if shape.isNull() or len(shape.Solids) != 1 or not shape.isValid() or shape.Volume <= 0:
        return False
    try:
        shape.check(True)  # the full check, self-intersections included
    except Exception as e:
        # A finding about continuity alone (a fillet on a freeform face) is not a defect.
        findings = [line for line in str(e).splitlines() if line.startswith('Error in')]
        if not findings or any('GeomAbs_C0' not in line for line in findings):
            log('shape check:', str(e)[:300])
            return False
    return True


def visible_models(doc):
    """Top-level visible objects that show a solid or a mesh: the finished model must be the only one."""
    found = []
    for o in doc.Objects:
        if not getattr(o, 'Visibility', False) or o.getParentGeoFeatureGroup() is not None:
            continue
        shape = getattr(o, 'Shape', None)
        if (shape is not None and not shape.isNull() and shape.Solids) or hasattr(o, 'Mesh'):
            found.append(o)
    return found


def tree(body):
    """The body's features and the sketches they are built from, or None with the reason logged
    when it is not a native sketch-driven PartDesign tree."""
    if body.TypeId != 'PartDesign::Body':
        log('sketch_tree: the model is a', body.TypeId, 'not a PartDesign::Body')
        return None
    if body.BaseFeature is not None:
        log('sketch_tree: the body starts from a BaseFeature, a shape made elsewhere')
        return None
    features = [o for o in body.Group if o.isDerivedFrom('PartDesign::Feature')]
    profiles = []
    for f in features:
        if f.TypeId in DERIVED:
            continue
        if f.TypeId not in SKETCH_BASED:
            log('sketch_tree:', f.Name, 'is a', f.TypeId, 'not a sketch-based feature')
            return None
        used = [f.Profile[0] if isinstance(f.Profile, (tuple, list)) else f.Profile]
        used += list(getattr(f, 'Sections', []) or [])
        spine = getattr(f, 'Spine', None)
        used += [spine[0] if isinstance(spine, (tuple, list)) else spine] if spine else []
        for s in used:
            s = s[0] if isinstance(s, (tuple, list)) else s
            if s is None or s.TypeId != 'Sketcher::SketchObject' or not s.Geometry:
                log('sketch_tree:', f.Name, 'is not driven by a sketch with geometry')
                return None
            if s not in profiles:
                profiles.append(s)
    if not any(f.TypeId in ADDITIVE for f in features):
        log('sketch_tree: no additive sketch-based feature')
        return None
    return features, profiles


def measure(body):
    """What a dimension change is compared on: volume, area, the box, the centre of mass and the
    moments of inertia in the body's own frame (a hole that moves changes only the last), or
    None when the body is no longer one valid solid."""
    shape = body.Shape
    if shape.isNull() or len(shape.Solids) != 1 or not shape.isValid() or shape.Volume <= 0:
        return None
    local = shape.Solids[0].copy()
    local.Placement = App.Placement()
    box, c, m = local.BoundBox, local.CenterOfMass, local.MatrixOfInertia
    return np.array([local.Volume, local.Area, box.XLength, box.YLength, box.ZLength, c.x, c.y, c.z,
                     m.A11, m.A22, m.A33, m.A12, m.A13, m.A23])


NUMERIC = {'App::PropertyFloat', 'App::PropertyLength', 'App::PropertyDistance', 'App::PropertyAngle', 'App::PropertyQuantity'}


def named_values(doc):
    """Every named dimension a designer can change, as (label, value, set): named driving
    constraints of sketches, aliased constant cells of spreadsheets, and numeric properties of a
    parameter object (a VarSet, or a scripted object used as one). One that follows another by
    an expression is not listed."""
    for o in doc.Objects:
        driven = {path.lstrip('.') for path, _ in o.ExpressionEngine}
        if o.TypeId == 'Sketcher::SketchObject':
            for i, c in enumerate(o.Constraints):
                if c.Name and c.Type in DIMENSIONAL and c.Driving and abs(c.Value) > 1e-9 and f'Constraints.{c.Name}' not in driven:
                    angle = c.Type == 'Angle'
                    yield (f'{o.Name}.{c.Name}', c.Value,
                           lambda v, o=o, i=i, angle=angle: o.setDatum(i, App.Units.Quantity(math.degrees(v), App.Units.Angle) if angle else v))
        elif o.TypeId == 'Spreadsheet::Sheet':
            for cell in o.getUsedCells():
                alias, text = o.getAlias(cell), str(o.getContents(cell))
                try:
                    value = float(text)
                except ValueError:
                    continue  # a label, a formula or a quantity with a unit
                if alias and abs(value) > 1e-9:
                    yield f'{o.Name}.{alias}', value, lambda v, o=o, cell=cell: o.set(cell, repr(v))
        elif o.TypeId in ('App::VarSet', 'App::FeaturePython'):
            for prop in o.PropertiesList:
                if o.getTypeIdOfProperty(prop) in NUMERIC and prop not in driven:
                    value = getattr(o, prop)
                    value = float(getattr(value, 'Value', value))
                    if abs(value) > 1e-9:
                        yield f'{o.Name}.{prop}', value, lambda v, o=o, prop=prop: setattr(o, prop, v)


def feature_lengths(body):
    """The lengths a designer changes on the features themselves: a pad's or pocket's own Length,
    when it is a number typed there and not bound to a named dimension. They are not named
    dimensions; changing one must only not break the part."""
    for f in body.Group:
        if f.isDerivedFrom('PartDesign::Feature') and hasattr(f, 'Length') and getattr(f, 'Type', '') == 'Length' \
                and 'Length' not in {p.lstrip('.') for p, _ in f.ExpressionEngine} and abs(f.Length.Value) > 1e-9:
            yield f'{f.Name}.Length', f.Length.Value, lambda v, f=f: setattr(f, 'Length', v)


def dimensions(doc, body, knobs, named=True):
    """For each knob (label, value, set): whether changing it moves the geometry and how (a unit
    vector of relative changes), each restored afterwards; the changes that break the part (3% up
    or down leaves no single valid solid or closes a void inside it); and the knobs that do not
    come back to their value (a profile that floats)."""
    base = measure(body)
    shells = len(body.Shape.Shells)
    size = max(base[2:5])
    scale = np.array([base[0], base[1]] + [size] * 6 + [base[0] * size ** 2] * 6)
    found, breaking, floating = [], [], []
    for label, value, change in list(knobs):
        if time.time() > SWEEP_END:  # hundreds of dimensions: `editable` fails, the other checks stand
            log('editable: the dimension sweep did not finish within', SWEEP_S, 's of the start')
            breaking.append('time limit')
            break
        effect = None

        def tried(factor):
            try:
                change(value * factor)
                doc.recompute()
                return None if invalid(doc) else measure(body)
            except Exception as e:
                log('dimension', label, 'x', factor, ':', str(e)[:120])
                return None
        for factor in (1.1, 0.9, 1.03, 0.97):
            now = tried(factor)
            if now is not None:
                delta = (now - base) / scale
                if np.abs(delta).max() > 1e-5:
                    effect = delta / np.linalg.norm(delta)
                break
        for factor in (1.03, 0.97):
            if tried(factor) is None or len(body.Shape.Shells) > shells:
                breaking.append(f'{label} x{factor}')
                log('dimension', label, 'x', factor, 'BREAKS the part')
        try:
            change(value)
            doc.recompute()
        except Exception as e:
            log('dimension', label, 'not restored:', str(e)[:120])
        back = measure(body)
        if named:
            found.append((label, effect))
            log('dimension', label, 'moves the geometry' if effect is not None else 'DRIVES NOTHING')
        if back is None or np.abs((back - base) / scale).max() > 1e-6:
            # A profile that floats: set back to its value, the solid is not where it was. Not editable.
            floating.append(label)
            log('dimension', label, 'DID NOT RETURN to its value')
            if back is None:
                break
            base = back
    return found, breaking, floating


def distinct(effects):
    """How many of the dimensions change the part in different ways: two that change it the same
    way in opposite directions (a length and a trim taken off it) count once."""
    kept = []
    for e in effects:
        if all(abs(float(np.dot(e, k))) < 0.98 for k in kept):
            kept.append(e)
    return len(kept)


# ---------------------------------------------------------------- the grade
def grade():
    passed = dict.fromkeys(CHECKS, False)
    metrics = {}
    expected = json.load(open(f'{TESTS}/expected.json'))
    if not os.path.exists(MODEL):
        log('no model at', MODEL)
        return passed, metrics
    try:
        doc = App.openDocument(MODEL)
    except Exception as e:
        log('valid: the file does not open:', str(e)[:300])
        return passed, metrics
    for o in doc.Objects:
        o.touch()
    doc.recompute()
    bad = invalid(doc)
    if bad:
        log('valid: invalid after reopen and recompute:', bad)

    models = visible_models(doc)
    if len(models) != 1:
        log('valid:', len(models), 'visible top-level objects show a solid or a mesh:', [o.Name for o in models])
        return passed, metrics
    model = models[0]
    if not one_solid(model.Shape):
        log('valid:', model.Name, 'has', len(model.Shape.Solids), 'solids, valid:', model.Shape.isValid())
        return passed, metrics
    passed['valid'] = not bad

    P, T = read_obj(f'{TESTS}/reference.obj.gz')
    iou, deviation, _ = fidelity(model.Shape, P, T)
    metrics.update(iou=round(iou, 4), surface_deviation=round(deviation, 4), faces=len(model.Shape.Faces))
    passed['surface_match'] = deviation <= SURFACE_MAX
    passed['iou'] = iou >= IOU_MIN

    found = tree(model)
    if found is None:
        return passed, metrics
    features, profiles = found
    geometry = sum(len(s.Geometry) for s in profiles)
    metrics.update(features=len(features), sketches=len(profiles), geometry=geometry)

    blocks = [s.Name for s in profiles if any(c.Type == 'Block' for c in s.Constraints)]
    bare = [s.Name for s in profiles if not any(c.Type in DIMENSIONAL and c.Driving for c in s.Constraints)]
    passed['sketch_tree'] = not blocks and not bare
    if blocks or bare:
        log('sketch_tree: Block constraints in', blocks, '; no driving dimension in', bare)

    dims, breaking, floating = dimensions(doc, model, named_values(doc))
    effects = [e for _, e in dims if e is not None]
    metrics.update(named_dimensions=len(dims), driving_dimensions=len(effects), distinct_dimensions=distinct(effects),
                   breaking_changes=len(breaking), floating_dimensions=len(floating))
    passed['editable'] = (len(dims) >= 1 and len(effects) == len(dims) and metrics['distinct_dimensions'] >= 2
                          and not breaking and not floating)
    if passed['editable']:
        # Only then the features' own typed lengths: they are not dimensions, but a small change
        # to one must not break the part either.
        _, breaking, floating = dimensions(doc, model, feature_lengths(model), named=False)
        metrics['breaking_changes'], metrics['floating_dimensions'] = len(breaking), len(floating)
        passed['editable'] = not breaking and not floating
    if not passed['editable']:
        log('editable:', len(dims), 'named dimensions,', len(effects), 'change the solid,', metrics['distinct_dimensions'], 'in different ways (at least 2, and none dead)')

    limits = {'faces': FACES[0] * expected['faces'] + FACES[1], 'features': FEATURES[0] * expected['features'] + FEATURES[1],
              'geometry': GEOMETRY[0] * expected['geometry'] + GEOMETRY[1]}
    over = {k: (metrics[k], limit) for k, limit in limits.items() if metrics[k] > limit}
    passed['compact'] = not over
    if over:
        log('compact: (count, limit)', over)
    return passed, metrics


def reward(passed, metrics):
    """Partial credit that rises with each criterion met and is 1 only on a pass. Without one
    valid solid nothing counts; without a PartDesign tree of sketch-based features neither
    editability nor fidelity does, whatever the IoU. IoU below the bar earns a share of its weight."""
    has_tree = 'features' in metrics
    counted = CHECKS if has_tree else ('valid',)
    total = sum(WEIGHTS[c] for c in counted if passed[c])
    if has_tree and not passed['iou']:
        total += WEIGHTS['iou'] * (metrics.get('iou', 0.0) / IOU_MIN) ** 2
    return 1.0 if all(passed.values()) else round(min(total, 0.99), 4)


def main():
    start = time.time()
    passed, metrics = dict.fromkeys(CHECKS, False), {}
    try:
        passed, metrics = grade()
    except Exception:
        log('grader error:', traceback.format_exc())
        metrics['grader_error'] = 1
    metrics['seconds'] = round(time.time() - start, 1)
    os.makedirs(OUT, exist_ok=True)
    with open(f'{OUT}/results', 'w') as f:
        f.writelines(f"{c}\t{'PASS' if passed[c] else 'FAIL'}\n" for c in CHECKS)
    with open(f'{OUT}/metrics.json', 'w') as f:
        json.dump(metrics, f)
    with open(f'{OUT}/check.log', 'w') as f:
        f.write('\n'.join(log_lines) + '\n')
    with open(f'{OUT}/reward.txt', 'w') as f:
        f.write(f'{reward(passed, metrics)}\n')


main()
