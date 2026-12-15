# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""What "an editable FreeCAD model" means, drawn from one run's saved model: the input mesh, the
model's feature tree, its named dimensions, and the solid rebuilt as dimensions are changed.

Two steps. In the eval's image, FreeCAD reads the model, changes one dimension (EDIT, SCALE), then
sweeps each dimension of SWEEP up to its factor in STEPS values, and writes what it found to
OUT/editable-model.json (RUN is a trial folder of a Harbor job, OUT a folder under your home folder):

    docker run --rm --network none -e EDIT=Base.Length -e SCALE=1.3 \
      -e SWEEP=Base.Length:1.3,Pocket.PocketLength:1.6,Holes.HoleDiameter:1.6 -e STEPS=7 \
      -v RUN/artifacts/app:/in:ro -v "$PWD/results":/code:ro -v OUT:/out \
      --entrypoint freecadcmd cad-env /code/editable_model.py

On the host, draw assets/editable-model.png (the one edit) and assets/editable-model.gif (the sweeps)
from it and the task's mesh:

    uv run --with matplotlib --with numpy --with pillow python results/editable_model.py OUT evals/val/TASK
"""
import json
import os
import sys

try:
    import FreeCAD as App
except ImportError:
    App = None

INK, MUTED, AXIS, GREEN, MESH = '#20271f', '#546052', '#aeb8ad', '#76b900', '#9aa39a'
KINDS = {'Sketcher::SketchObject': 'Sketch', 'PartDesign::Pad': 'Pad', 'PartDesign::Pocket': 'Pocket',
         'PartDesign::Revolution': 'Revolution', 'PartDesign::Groove': 'Groove', 'PartDesign::Fillet': 'Fillet',
         'PartDesign::Chamfer': 'Chamfer', 'PartDesign::AdditiveLoft': 'Loft', 'PartDesign::AdditivePipe': 'Sweep'}


def read_model() -> None:
    """Inside FreeCAD: the tree, the named dimensions, and the solid at each value of each edit."""
    doc = App.openDocument('/in/model.FCStd')
    body = next(o for o in doc.Objects if o.TypeId == 'PartDesign::Body')

    def solid() -> dict:
        points, faces = body.Shape.tessellate(0.1)
        return {'points': [[round(x, 3) for x in p] for p in points], 'faces': faces,
                'valid': body.Shape.isValid(), 'solids': len(body.Shape.Solids)}

    def value(sketch: str, name: str) -> float:
        return next(c.Value for c in doc.getObject(sketch).Constraints if c.Name == name)

    def set_to(sketch: str, name: str, new: float) -> dict:
        doc.getObject(sketch).setDatum(name, App.Units.Quantity(f'{new} mm'))
        doc.recompute()
        return solid()

    tree, dimensions = [], []
    for feature in body.Group:
        if feature.TypeId not in KINDS:
            continue
        if feature.TypeId == 'Sketcher::SketchObject':
            dimensions += [{'sketch': feature.Name, 'name': c.Name, 'value': round(c.Value, 2)}
                           for c in feature.Constraints if c.Name]
            continue
        driven = [expression.split('.')[-1] for prop, expression in feature.ExpressionEngine if prop == 'Length']
        profile = getattr(feature, 'Profile', None)
        tree.append({'name': feature.Name, 'kind': KINDS[feature.TypeId], 'driven_by': driven[0] if driven else None,
                     'sketch': profile[0].Name if profile else None})
    before = solid()
    sketch, name = os.environ.get('EDIT', 'Base.Length').split('.')
    old = value(sketch, name)
    new = round(old * float(os.environ.get('SCALE', '1.3')), 1)
    after = set_to(sketch, name, new)
    set_to(sketch, name, old)
    sweeps, steps = [], int(os.environ.get('STEPS', '7'))
    for item in filter(None, os.environ.get('SWEEP', '').split(',')):
        (sk, nm), factor = item.split(':')[0].split('.'), float(item.split(':')[1])
        start, frames = value(sk, nm), []
        for i in range(steps):
            v = round(start * (1 + (factor - 1) * i / (steps - 1)), 2)
            shape = set_to(sk, nm, v)
            if not shape['valid'] or shape['solids'] != 1:  # the sweep ends at the last value that rebuilds
                break
            frames.append({'value': v, **shape})
        set_to(sk, nm, start)
        sweeps.append({'sketch': sk, 'name': nm, 'frames': frames})
    json.dump({'body': body.Name, 'tree': tree, 'dimensions': dimensions, 'before': before, 'after': after,
               'edit': {'sketch': sketch, 'name': name, 'old': round(old, 2), 'new': new}, 'sweeps': sweeps},
              open('/out/editable-model.json', 'w'))


def read_obj(path: str):
    import gzip
    import numpy as np
    points, faces = [], []
    for line in gzip.open(path, 'rt'):
        part = line.split()
        if part[:1] == ['v']:
            points.append([float(x) for x in part[1:4]])
        elif part[:1] == ['f']:
            faces.append([int(x.split('/')[0]) - 1 for x in part[1:4]])
    return np.array(points), np.array(faces)


def draw(out: str, task: str) -> None:
    import matplotlib
    matplotlib.use('Agg')
    import matplotlib.pyplot as plt
    import numpy as np
    from matplotlib.colors import to_rgb

    data = json.load(open(out + '/editable-model.json'))
    mesh = read_obj(task + '/environment/reference.obj.gz')
    a, e = np.radians(-58), np.radians(30)
    eye = np.array([np.cos(e) * np.cos(a), np.cos(e) * np.sin(a), np.sin(e)])  # towards the camera
    right = np.array([-np.sin(a), np.cos(a), 0])
    up = np.cross(eye, right)
    light = np.array([0.2, -0.45, 0.87])
    FLIP = np.array([1, -1, -1])  # half a turn about x: the side with the pocket faces the camera

    def arrays(shape: dict):
        return np.array(shape['points']) * FLIP, np.array(shape['faces'])

    def frame_of(solids: list) -> tuple:
        """One camera frame (left, bottom, width) that holds every solid given, so they share a scale."""
        every = np.concatenate([points for points, _ in solids])
        u, v = every @ right, every @ up
        width = max(np.ptp(u), np.ptp(v) / 0.78) * 1.06
        return u.min() - 0.03 * width, v.min() - 0.03 * width, width

    def render(points, faces, colour, frame, px=900):
        """The part as an image: a depth buffer, flat shading, and a line where two faces meet or one
        hides another."""
        x0, y0, width = frame
        rows, scale = int(px * 0.78), px / width
        triangles = points[faces]
        normals = np.cross(triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0])
        normals /= np.linalg.norm(normals, axis=1, keepdims=True) + 1e-12
        depth = np.full((rows, px), -1e9)
        face = np.full((rows, px), -1)
        for i in np.flatnonzero(normals @ eye > 0):
            u, v, w = (triangles[i] @ right - x0) * scale, (triangles[i] @ up - y0) * scale, triangles[i] @ eye
            c0, c1 = max(int(u.min()), 0), min(int(u.max()) + 1, px - 1)
            r0, r1 = max(int(v.min()), 0), min(int(v.max()) + 1, rows - 1)
            if c1 < c0 or r1 < r0:
                continue
            x, y = np.meshgrid(np.arange(c0, c1 + 1) + 0.5, np.arange(r0, r1 + 1) + 0.5)
            area = (v[1] - v[2]) * (u[0] - u[2]) + (u[2] - u[1]) * (v[0] - v[2])
            if abs(area) < 1e-12:
                continue
            l0 = ((v[1] - v[2]) * (x - u[2]) + (u[2] - u[1]) * (y - v[2])) / area
            l1 = ((v[2] - v[0]) * (x - u[2]) + (u[0] - u[2]) * (y - v[2])) / area
            z = l0 * w[0] + l1 * w[1] + (1 - l0 - l1) * w[2]
            win = (l0 >= -1e-9) & (l1 >= -1e-9) & (l0 + l1 <= 1 + 1e-9) & (z > depth[r0:r1 + 1, c0:c1 + 1])
            depth[r0:r1 + 1, c0:c1 + 1][win] = z[win]
            face[r0:r1 + 1, c0:c1 + 1][win] = i
        shade = 0.55 + 0.45 * np.clip(normals @ light, 0, 1)
        image = np.ones((rows, px, 4))
        image[..., :3] = shade[face][..., None] * np.array(to_rgb(colour))
        image[..., 3] = face >= 0
        edge = np.zeros((rows, px), bool)
        for axis in (0, 1):  # a crease (normals differ) or a step in depth, against the next pixel
            a, b = face, np.roll(face, 1, axis)
            turn = (normals[a] * normals[b]).sum(-1) < 0.9
            jump = np.abs(depth - np.roll(depth, 1, axis)) > 0.02 * width
            edge |= (a >= 0) & (b >= 0) & (turn | jump)
        image[edge, :3] *= 0.55
        return image[::-1]

    def page(mesh_image, solid_image, sketch, name, value, note, dpi):
        """The four panels, with dimension `name` of `sketch` at `value` and the solid it gives."""
        fig = plt.figure(figsize=(20, 5.4), facecolor='white', dpi=dpi)
        for left, image, title, text in ((0.005, mesh_image, '1  The input',
                                          'A mesh: triangles only, no features, no dimensions'),
                                         (0.755, solid_image, '4  One dimension changed', note)):
            ax = fig.add_axes((left, 0.02, 0.24, 0.70))
            ax.imshow(image, interpolation='antialiased')
            ax.set_anchor('SW')
            ax.set_axis_off()
            fig.text(left + 0.008, 0.88, title, fontsize=17, fontweight='bold', color=INK)
            fig.text(left + 0.008, 0.81, text, fontsize=12.5, color=MUTED)
        ax = fig.add_axes((0.25, 0.0, 0.5, 1.0))
        ax.set_xlim(0, 1)
        ax.set_ylim(0, 1)
        ax.set_axis_off()
        ax.text(0.03, 0.88, '2  The feature tree', fontsize=17, fontweight='bold', color=INK)
        ax.text(0.03, 0.81, 'Features, each built on a sketch', fontsize=12.5, color=MUTED)
        ax.text(0.03, 0.69, data['body'], fontsize=14, fontweight='bold', color=INK)
        rows = []
        for feature in data['tree']:  # the feature built on the sketch being edited is marked with it
            driven = f', length = {feature["driven_by"]}' if feature['driven_by'] else ''
            rows.append((0.07, feature['name'], feature['kind'] + driven, feature['sketch'] == sketch))
            if feature['sketch']:
                rows.append((0.12, feature['sketch'], 'Sketch', feature['sketch'] == sketch))
        step = 0.62 / max(len(rows) + 1, len(data['dimensions']) + 1)
        for i, (indent, label, kind, marked) in enumerate(rows):
            y = 0.69 - (i + 1) * step
            if marked:
                ax.add_patch(plt.Rectangle((indent - 0.012, y - step * 0.42), 0.50 - indent, step * 0.84,
                                           color=GREEN, alpha=0.16, linewidth=0))
            ax.plot([indent - 0.03, indent - 0.03, indent - 0.016], [y + step * 0.6, y, y], color=AXIS, linewidth=1.2)
            ax.text(indent, y, label, fontsize=13.5, color=INK, va='center', fontweight='bold' if marked else 'normal')
            ax.text(0.26, y, kind, fontsize=11.5, color=MUTED, va='center')
        ax.text(0.55, 0.88, '3  Named dimensions', fontsize=17, fontweight='bold', color=INK)
        ax.text(0.55, 0.81, 'Change one and the part follows', fontsize=12.5, color=MUTED)
        for i, d in enumerate(data['dimensions']):
            y = 0.69 - i * step
            changed = (d['sketch'], d['name']) == (sketch, name)
            if changed:
                ax.add_patch(plt.Rectangle((0.54, y - step * 0.42), 0.44, step * 0.84, color=GREEN, alpha=0.16,
                                           linewidth=0))
            weight = 'bold' if changed else 'normal'
            ax.text(0.555, y, d['name'], fontsize=13.5, color=INK, va='center', fontweight=weight)
            ax.text(0.715, y, 'in ' + d['sketch'], fontsize=11.5, color=MUTED, va='center')
            ax.text(0.97, y, value if changed else f'{d["value"]:g} mm', fontsize=13.5, color=INK, va='center',
                    ha='right', fontweight=weight)
        return fig

    assets = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'assets')
    edit, flipped_mesh = data['edit'], (mesh[0] * FLIP, mesh[1])
    pair = [arrays(data['before']), arrays(data['after'])]
    fig = page(render(*flipped_mesh, MESH, frame_of([flipped_mesh])), render(*pair[1], GREEN, frame_of(pair)),
               edit['sketch'], edit['name'], f'{edit["old"]:g} → {edit["new"]:g} mm',
               f'{edit["name"]} {edit["old"]:g} → {edit["new"]:g} mm, and the solid rebuilds', 100)
    fig.savefig(os.path.join(assets, 'editable-model.png'), facecolor='white')
    plt.close(fig)
    print(f'before: valid {data["before"]["valid"]}, {data["before"]["solids"]} solid; '
          f'after: valid {data["after"]["valid"]}, {data["after"]["solids"]} solid')
    if not data.get('sweeps'):
        return

    from PIL import Image
    mesh_image = render(*flipped_mesh, MESH, frame_of([flipped_mesh]), 450)
    shapes = [[arrays(f) for f in sweep['frames']] for sweep in data['sweeps']]
    camera = frame_of([s for sweep in shapes for s in sweep])  # one camera and one scale for every frame
    frames, times = [], []
    for sweep, solids in zip(data['sweeps'], shapes):
        pages = []
        for f, shape in zip(sweep['frames'], solids):
            fig = page(mesh_image, render(*shape, GREEN, camera, 450), sweep['sketch'], sweep['name'],
                       f'{f["value"]:.1f} mm', f'{sweep["name"]} = {f["value"]:.1f} mm, and the solid rebuilds', 75)
            fig.canvas.draw()
            pages.append(Image.fromarray(np.asarray(fig.canvas.buffer_rgba())[..., :3].copy()))
            plt.close(fig)
        frames += pages + pages[-2::-1]  # up and back down
        times += [110] * (len(pages) - 1) + [900] + [110] * (len(pages) - 2) + [700]
    palette = frames[len(frames) // 2].quantize(64, dither=Image.Dither.NONE)
    frames = [f.quantize(palette=palette, dither=Image.Dither.NONE) for f in frames]
    frames[0].save(os.path.join(assets, 'editable-model.gif'), save_all=True, append_images=frames[1:],
                   duration=times, loop=0, optimize=True)
    print(f'{len(frames)} frames, {os.path.getsize(os.path.join(assets, "editable-model.gif")) / 1e6:.1f} MB')


if App:
    read_model()
elif __name__ == '__main__':
    draw(sys.argv[1].rstrip('/'), sys.argv[2].rstrip('/'))
