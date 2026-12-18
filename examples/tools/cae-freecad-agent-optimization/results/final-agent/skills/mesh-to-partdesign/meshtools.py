# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Small numpy building blocks for measuring a triangle mesh in its own frame.

Use from your own script (python3 or freecadcmd):
    import sys; sys.path.insert(0, '/agent/skills/mesh-to-partdesign')
    import meshtools as mt
Or print a first report of any mesh:  python3 meshtools.py /app/reference.obj
Nothing here builds a model: each function measures one thing; you decide what it means.
"""
import sys

import numpy as np


def load(path):
    """Vertices (n,3) and triangles (m,3) of an OBJ file (faces fan-triangulated, welded)."""
    vs, fs = [], []
    for line in open(path):
        p = line.split()
        if not p:
            continue
        if p[0] == 'v':
            vs.append([float(x) for x in p[1:4]])
        elif p[0] == 'f':
            i = [int(x.split('/')[0]) for x in p[1:]]
            i = [k - 1 if k > 0 else len(vs) + k for k in i]
            fs += [[i[0], i[k], i[k + 1]] for k in range(1, len(i) - 1)]
    V, F = np.array(vs), np.array(fs)
    _, first, inv = np.unique(np.round(V, 6), axis=0, return_index=True, return_inverse=True)
    return V[first], inv.reshape(-1)[F]


def tri_normals(V, F):
    """Unit normal and area of every triangle."""
    c = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]])
    a = np.linalg.norm(c, axis=1)
    return c / np.maximum(a, 1e-30)[:, None], a / 2


def summary(V, F):
    """Volume, area, volume centroid, world bounding box, and whether the mesh is closed."""
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]
    six = np.einsum('ij,ij->i', a, np.cross(b, c))
    vol = six.sum() / 6
    e = np.sort(np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]), axis=1)
    _, n = np.unique(e, axis=0, return_counts=True)
    return {'volume': float(vol), 'area': float(tri_normals(V, F)[1].sum()),
            'centroid': ((a + b + c) * six[:, None]).sum(0) / (24 * vol),
            'bbox_min': V.min(0), 'bbox_max': V.max(0), 'closed': bool((n == 2).all())}


def directions(V, F, angle_deg=2.0, min_area=0.02):
    """Directions that carry flat faces: [(unit direction, [(offset, area, side), ...]), ...],
    largest flat area first. offset = direction . point of the plane; side +1 when the face looks
    along +direction, -1 against. Two faces at different offsets with opposite sides are the
    two ends of a slab; same side at two offsets is a step or a floor."""
    N, A = tri_normals(V, F)
    tot, cos, left, out = A.sum(), np.cos(np.radians(angle_deg)), np.ones(len(F), bool), []
    scale = np.linalg.norm(V.max(0) - V.min(0))
    while left.any():
        i = np.flatnonzero(left)[np.argmax(A[left])]
        d = N[i]
        dots = N @ d
        both = left & (np.abs(dots) > cos)
        left &= ~both
        levels = {}
        for t in np.flatnonzero(both):
            off = V[F[t]] @ d
            if np.ptp(off) > 1e-4 * scale:
                continue
            key = (round(float(off.mean()) / (1e-4 * scale)), 1 if dots[t] > 0 else -1)
            a0, m0 = levels.get(key, (0.0, 0.0))
            levels[key] = (a0 + A[t], m0 + A[t] * off.mean())
        levels = [(float(m / a), float(a), k[1]) for k, (a, m) in sorted(levels.items()) if a > 1e-3 * tot]
        area = sum(l[1] for l in levels)
        if area > min_area * tot:
            out.append((d, levels, area))
    out.sort(key=lambda o: -o[2])
    return [(d, lv) for d, lv, _ in out]


def axis_candidates(V, F):
    """Candidate part axes (unit vectors): eigenvectors of the area-weighted second moment of
    the normals (the odd one out is a revolve or prism axis), then of the vertex covariance."""
    N, A = tri_normals(V, F)
    w1, e1 = np.linalg.eigh((N * A[:, None]).T @ N / A.sum())
    w2, e2 = np.linalg.eigh(np.cov((V - V.mean(0)).T))
    return [e1[:, 0], e1[:, 2], e1[:, 1], e2[:, 2], e2[:, 0], e2[:, 1]], w1


def revolve_profile(V, point, axis, tol=2e-4):
    """Vertices as (position along axis, radius about it), relative to `point`.
    Returns (profile, score): profile = [(z, r, count)] of distinct pairs sorted by z, and
    score = share of vertices whose pair repeats at least 8 times. A score near 1 means the part
    is that profile revolved; the vertex radius is the true radius (inscribed polygon). Pairs
    with a low count are features that are not revolved: model them separately."""
    axis = np.asarray(axis) / np.linalg.norm(axis)
    d = V - np.asarray(point)
    z = d @ axis
    r = np.linalg.norm(d - np.outer(z, axis), axis=1)
    s = tol * max(np.ptp(z), r.max(), 1e-9)
    keys, n = np.unique(np.round(np.c_[z, r] / s), axis=0, return_counts=True)
    prof = [(float(k[0] * s), float(k[1] * s), int(c)) for k, c in zip(keys, n)]
    return prof, float(n[n >= 8].sum() / len(V))


def revolve_outline(V, F, point, axis, tol=2e-4, min_count=8):
    """The revolved profile in drawing order, from the mesh's own edges: a list of chains, each
    (points [(radius, height), ...] with points on a straight run dropped, closed). A straight
    cone wall is one segment whatever the number of vertex rings on it. A chain whose
    two ends reach the axis is closed along it; an open chain ends where the revolved surface runs into
    features that are not revolved, which you close yourself. [] when the pairs do not chain."""
    axis = np.asarray(axis) / np.linalg.norm(axis)
    d = V - np.asarray(point)
    z = d @ axis
    r = np.linalg.norm(d - np.outer(z, axis), axis=1)
    s = tol * max(np.ptp(z), r.max(), 1e-9)
    keys, inv, n = np.unique(np.round(np.c_[z, r] / s), axis=0, return_inverse=True, return_counts=True)
    inv = inv.reshape(-1)
    ok = (n >= min_count) | (keys[:, 1] < 5)                 # revolved rings, and points on the axis
    e = inv[np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]])]
    e = np.unique(np.sort(e[e[:, 0] != e[:, 1]], axis=1), axis=0)
    joins = set(e[ok[e].sum(1) == 1].ravel().tolist())       # rings that touch a feature that is not revolved
    nb = {}
    for a, b in e[ok[e].all(1)]:
        nb.setdefault(int(a), []).append(int(b))
        nb.setdefault(int(b), []).append(int(a))
    if not nb or max(len(v) for v in nb.values()) > 2:
        return []
    chains, seen = [], set()
    for start in sorted(nb, key=lambda k: (len(nb[k]), keys[k, 0], keys[k, 1])):   # open ends first
        if start in seen:
            continue
        path, prev, cur = [start], None, start
        seen.add(start)
        while True:
            step = [k for k in nb[cur] if k != prev and k not in seen]
            if not step:
                break
            prev, cur = cur, step[0]
            path.append(cur)
            seen.add(cur)
        closed = len(path) > 2 and path[0] in nb[path[-1]]
        pts = np.c_[keys[path, 1], keys[path, 0]] * s
        if not closed:                                        # a flat end without a centre vertex reaches the axis
            if path[0] not in joins and pts[0, 0] > 5 * s:
                pts = np.r_[[[0.0, pts[0, 1]]], pts]
            if path[-1] not in joins and pts[-1, 0] > 5 * s:
                pts = np.r_[pts, [[0.0, pts[-1, 1]]]]
            closed = pts[0, 0] < 5 * s and pts[-1, 0] < 5 * s  # both ends on the axis
        c = corners(pts) if closed else np.r_[pts[:1], corners(pts)[1:-1] if len(pts) > 2 else pts[:0], pts[-1:]]
        chains.append(([(float(x), float(y)) for x, y in c], closed))
    return chains


def enclosed_area(levels):
    """Of the levels of one flat direction (from `directions`): the flat area that faces a void
    closed on both sides along that direction (a face looking + below a face looking -, e.g.
    the two inner walls of a cavity). 0 means nothing is undercut along the direction: the part
    can be made by pads and pockets from its two ends, which is how a cavity is seen from its
    opening."""
    free = total = 0.0
    for _, a, side in sorted(levels):
        if side > 0:
            free += a
        else:
            total += min(a, free)
            free -= min(a, free)
    return total


def slanted_faces(V, F, frame, angle_deg=2.0, min_area=0.002):
    """Flat faces that are neither across nor along the frame's Z (a ramp, a chamfer, a draft):
    [(unit normal in frame coordinates, area, triangle indices), ...]. Flat levels and
    sections at a few heights do not show these."""
    N, A = tri_normals(V, F)
    out = []
    for d, lv in directions(V, F, angle_deg, min_area):
        if 0.05 < abs(d @ frame[2]) < 0.999:
            for sign in (1, -1):
                t = np.flatnonzero(N @ d * sign > np.cos(np.radians(angle_deg)))
                if len(t) and A[t].sum() > min_area * A.sum():
                    out.append((frame @ d * sign, float(A[t].sum()), t))
    return out


def make_frame(w, u_hint):
    """Right-handed orthonormal frame (rows u, v, w) with w along the part axis."""
    w = np.asarray(w, float) / np.linalg.norm(w)
    u = np.asarray(u_hint, float) - np.dot(u_hint, w) * w
    if np.linalg.norm(u) < 1e-6:
        u = np.cross(w, [1, 0, 0]) if abs(w[0]) < 0.9 else np.cross(w, [0, 1, 0])
    u /= np.linalg.norm(u)
    return np.array([u, np.cross(w, u), w])


def to_frame(V, origin, frame):
    """World points -> frame coordinates (columns: along u, v, w)."""
    return (np.atleast_2d(V) - np.asarray(origin)) @ np.asarray(frame).T


def _chain(segs, tol):
    """Chain 2D or 3D segments [(p, q), ...] into closed loops of points."""
    key = lambda p: tuple(np.round(np.asarray(p) / tol).astype(int))
    nxt = {}
    for p, q in segs:
        if key(p) != key(q):
            nxt.setdefault(key(p), []).append((key(q), q))
            nxt.setdefault(key(q), []).append((key(p), p))
    loops, used = [], set()
    for start in list(nxt):
        if start in used:
            continue
        loop, prev, cur = [], None, start
        while cur not in used:
            used.add(cur)
            step = [(k, p) for k, p in nxt[cur] if k != prev and k not in used] or \
                   [(k, p) for k, p in nxt[cur] if k == start and k != prev]
            if not step:
                break
            loop.append(step[0][1])
            prev, cur = cur, step[0][0]
        if len(loop) >= 3:
            loops.append(np.array(loop))
    return loops


def level_loops(V, F, origin, frame, z, tol=None):
    """Outlines of the flat faces lying in the plane w = z of the frame: 2D loops (u, v).
    These are exact outlines (true corners), available only where the part has a flat face."""
    P = to_frame(V, origin, frame)
    tol = tol or 1e-4 * np.linalg.norm(np.ptp(P, axis=0))
    on = np.abs(P[:, 2] - z) < tol
    T = F[on[F].all(1)]
    e = np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]])
    es, n = np.unique(np.sort(e, axis=1), axis=0, return_counts=True)
    return _chain([(P[a, :2], P[b, :2]) for a, b in es[n == 1]], tol)


def section_loops(V, F, origin, frame, z, tol=None):
    """Cross-section of the mesh by the plane w = z of the frame: 2D loops (u, v). Works at
    any height; pick z between levels, not on one (a cut through a flat face is degenerate)."""
    P = to_frame(V, origin, frame)
    tol = tol or 1e-4 * np.linalg.norm(np.ptp(P, axis=0))
    d = P[:, 2] - z
    segs = []
    for t in F[(d[F].min(1) < 0) & (d[F].max(1) > 0)]:
        pts = []
        for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])):
            if (d[a] < 0) != (d[b] < 0):
                pts.append(P[a, :2] + (P[b, :2] - P[a, :2]) * (d[a] / (d[a] - d[b])))
        if len(pts) == 2:
            segs.append((pts[0], pts[1]))
    return _chain(segs, tol)


def loop_area(loop):
    """Enclosed area of a 2D loop (positive value)."""
    x, y = loop[:, 0], loop[:, 1]
    return abs(float(np.dot(x, np.roll(y, -1)) - np.dot(y, np.roll(x, -1))) / 2)


def corners(loop, angle_deg=1.0):
    """The loop without points that lie on a straight run: its true corners."""
    a, b = loop - np.roll(loop, 1, axis=0), np.roll(loop, -1, axis=0) - loop
    cross = a[:, 0] * b[:, 1] - a[:, 1] * b[:, 0]
    ang = np.degrees(np.abs(np.arctan2(cross, (a * b).sum(1))))
    return loop[ang > angle_deg]


def fit_circle(loop):
    """Least-squares circle through 2D points: (centre, radius, worst deviation / radius)."""
    A = np.c_[2 * loop, np.ones(len(loop))]
    sol = np.linalg.lstsq(A, (loop ** 2).sum(1), rcond=None)[0]
    c = sol[:2]
    r = float(np.sqrt(sol[2] + c @ c))
    return c, r, float(np.abs(np.linalg.norm(loop - c, axis=1) - r).max() / r)


def describe(loop):
    """What a 2D loop is: {'kind': 'circle'|'rectangle'|'polygon', 'area', ...}.
    circle: centre, diameter (vertices lie on the true circle). rectangle: centre, size (du, dv),
    angle of its first side to u in degrees. polygon: its corners, and when most of them lie on
    one circle, 'circle' = (centre, diameter, the corners off it): a circle with a notch or a
    tab, i.e. two simple outlines that overlap."""
    c = corners(loop)
    out = {'area': loop_area(loop), 'points': len(loop)}
    cc, r, dev = fit_circle(loop)
    if len(c) >= 8 and dev < 5e-3:
        return {**out, 'kind': 'circle', 'centre': cc, 'diameter': 2 * r}
    if len(c) == 4:
        s = np.roll(c, -1, axis=0) - c
        if abs(s[0] @ s[1]) < 1e-3 * np.linalg.norm(s[0]) * np.linalg.norm(s[1]):
            ang = float(np.degrees(np.arctan2(s[0][1], s[0][0])))
            size = (np.linalg.norm(s[0]), np.linalg.norm(s[1]))
            ang = (ang + 45) % 180 - 45
            if ang > 45:
                ang, size = ang - 90, size[::-1]
            return {**out, 'kind': 'rectangle', 'centre': c.mean(0), 'size': size, 'angle': ang}
    out = {**out, 'kind': 'polygon', 'corners': c, 'min': loop.min(0), 'max': loop.max(0)}
    on = np.ones(len(c), bool)
    for tol in (0.2, 0.05, 5e-3, 5e-3):               # is most of the outline one circle?
        if on.sum() < 8:
            break
        cc, r, _ = fit_circle(c[on])
        on = np.abs(np.linalg.norm(c - cc, axis=1) - r) < tol * r
    if on.sum() >= max(8, 0.6 * len(c)):
        out['circle'] = (cc, 2 * r, c[~on])
    return out


def _fmt(d):
    f = lambda a: '(' + ', '.join(f'{x:.3f}' for x in np.atleast_1d(a)) + ')'
    if d['kind'] == 'circle':
        return f"circle centre {f(d['centre'])} diameter {d['diameter']:.3f}"
    if d['kind'] == 'rectangle':
        return f"rectangle centre {f(d['centre'])} size {f(d['size'])} angle {d['angle']:.1f}"
    c = d['corners']
    pts = ' '.join(f(p) for p in c) if len(c) <= 12 else f'{len(c)} corners (curved outline)'
    if 'circle' in d:
        cc, dia, off = d['circle']
        pts = (f'{len(c)} corners, {len(c) - len(off)} of them on a circle centre {f(cc)} diameter {dia:.3f}; '
               f'off it: ' + ' '.join(f(p) for p in off[:12]))
    return f"polygon area {d['area']:.2f} box {f(d['min'])}..{f(d['max'])}: {pts}"


def report(path):
    """A first reading of any mesh: size, flat directions and their levels, the axis test, a
    proposed frame, and the outlines at each flat level and at a few sections in that frame."""
    V, F = load(path)
    s = summary(V, F)
    f = lambda a: '(' + ', '.join(f'{x:.4f}' for x in a) + ')'
    print(f"vertices {len(V)} triangles {len(F)} closed {s['closed']} volume {s['volume']:.3f} area {s['area']:.3f}")
    print(f"world bbox {f(s['bbox_min'])} .. {f(s['bbox_max'])}  centroid {f(s['centroid'])}")
    dirs = directions(V, F)
    cands, eig = axis_candidates(V, F)
    print('normal-moment eigenvalues', f(eig), '(one odd value: revolve or prism axis)')
    best = max(((revolve_profile(V, s['centroid'], a)[1], i) for i, a in enumerate(cands)))
    for i, (d, lv) in enumerate(dirs[:6]):
        print(f'flat direction {i} {f(d)}: ' + '; '.join(f'offset {o:.3f} area {a:.1f} side {k:+d}' for o, a, k in lv[:10]))
    if best[0] > 0.6:
        w = cands[best[1]]
        print(f'REVOLVED about axis {f(w)} through the centroid: score {best[0]:.2f}')
    elif dirs:
        # Z along the flat direction with the least enclosed void (see enclosed_area): a cavity
        # is then seen from its opening, as an outline at the rim and again at its floor.
        enc = [enclosed_area(lv) for _, lv in dirs[:6]]
        i = min(range(len(enc)), key=lambda k: (round(enc[k] / (0.01 * s['area'])), k))
        w = dirs[i][0]
        if i:
            if dirs[i][1][0][1] < dirs[i][1][-1][1]:          # Z=0 on the larger (closed) end
                w = -w
            print(f'frame Z along flat direction {i}: enclosed void area {enc[i]:.1f} there, {enc[0]:.1f} along '
                  f'direction 0. A cavity opens along Z: its outline is on the rim level and on its floor level')
    else:
        w = cands[3]
        print('no flat faces: frame from vertex covariance')
    perp = [d for d, _ in dirs if abs(d @ w) < 0.05]
    fr = make_frame(w, perp[0] if perp else cands[3])
    P = to_frame(V, s['centroid'], fr)
    origin = s['centroid'] + fr[2] * P[:, 2].min()
    if best[0] <= 0.6:
        origin = origin + fr[0] * (P[:, 0].min() + P[:, 0].max()) / 2 + fr[1] * (P[:, 1].min() + P[:, 1].max()) / 2
    zmin = sorted(level_loops(V, F, origin, fr, 0.0), key=loop_area, reverse=True)
    if best[0] <= 0.6 and zmin and len(corners(zmin[0])) < 40:
        c = corners(zmin[0])                      # X along the longest straight edge of the base outline
        e = np.roll(c, -1, axis=0) - c
        e = e[np.argmax(np.linalg.norm(e, axis=1))]
        fr = make_frame(fr[2], e[0] * fr[0] + e[1] * fr[1])
        P = to_frame(V, s['centroid'], fr)
        origin = s['centroid'] + fr.T @ np.r_[(P[:, :2].min(0) + P[:, :2].max(0)) / 2, P[:, 2].min()]
    P = to_frame(V, origin, fr)
    print(f'proposed frame: origin {f(origin)}\n  X {f(fr[0])}\n  Y {f(fr[1])}\n  Z {f(fr[2])}')
    print(f'extent in frame: X {P[:,0].min():.3f}..{P[:,0].max():.3f}  Y {P[:,1].min():.3f}..{P[:,1].max():.3f}  Z {P[:,2].min():.3f}..{P[:,2].max():.3f}')
    if best[0] > 0.6:
        prof, _ = revolve_profile(V, origin, fr[2])
        print('profile (z, r, count):', ' '.join(f'({z:.3f}, {r:.3f}, {n})' for z, r, n in prof[:60]))
        for pts, closed in revolve_outline(V, F, origin, fr[2]):
            print('revolved outline (radius, height) in drawing order, corners only: '
                  + ' '.join(f'({x:.3f}, {y:.3f})' for x, y in pts[:40])
                  + (' closed' if closed else ' OPEN: its ends run into features that are not revolved'))
    zs = sorted({round(o - origin @ fr[2], 4) for d, lv in dirs if abs(d @ fr[2]) > 0.999
                 for o in [l[0] * np.sign(d @ fr[2]) for l in lv]})
    for z in zs:
        for lp in sorted(level_loops(V, F, origin, fr, z), key=loop_area, reverse=True)[:8]:
            print(f'flat face outline at Z={z:.3f}: {_fmt(describe(lp))}')
    sl = slanted_faces(V, F, fr)
    for nrm, a, t in sl[:8] if best[0] <= 0.6 else []:
        Q = P[np.unique(F[t])]
        print(f'slanted flat face: normal in frame {f(nrm)} area {a:.1f}, over X {Q[:,0].min():.3f}..{Q[:,0].max():.3f} '
              f'Y {Q[:,1].min():.3f}..{Q[:,1].max():.3f} Z {Q[:,2].min():.3f}..{Q[:,2].max():.3f}')
    if len(sl) > 8 and best[0] <= 0.6:
        print(f'{len(sl)} slanted flat faces in all (a faceted curved or tapered surface)')
    h = P[:, 2].max()
    for t in (0.25, 0.5, 0.75):
        for lp in sorted(section_loops(V, F, origin, fr, t * h), key=loop_area, reverse=True)[:8]:
            print(f'section at Z={t * h:.3f} ({t:.0%}): {_fmt(describe(lp))}')


if __name__ == '__main__':
    report(sys.argv[1] if len(sys.argv) > 1 else '/app/reference.obj')
