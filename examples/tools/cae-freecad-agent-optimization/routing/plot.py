# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Runs passed against cost savings for each route, drawn like NeMo Switchyard's benchmarks.

    uv run --with matplotlib python routing/plot.py OUT [SPLIT]

Reads OUT/results.json (routing/analyze.py), writes OUT/cost-accuracy.png (cost-accuracy-SPLIT.png
for one split) and prints the table. SPLIT is all (default: every split that ran), train, val or test. Savings compare a route's model cost per run with
the capable model alone.
"""
import json
import sys

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt

ROUTE, SINGLE = '#76b900', '#f3b700'
INK, MUTED, GRID, AXIS = '#20271f', '#546052', '#e3e7e2', '#aeb8ad'
NAMES = {'auto': 'Stage (default)', 'plan-execute': 'Plan/Execute', 'task': 'LLM classifier',
         'opus-first': 'Composite (capable first)', 'opus-until-clean': 'Stage (Opus until clean build)',
         'opus-on-errors': 'Stage (Opus on errors)'}  # the routes drawn, beside the two single models


def main(out: str, split: str = 'all') -> None:
    results = json.load(open(out + '/results.json'))
    efficient, capable = results['models']['super'], results['models']['capable']
    short = capable['short']
    names = {'super': f'{efficient["short"]} only', 'capable': f'{short} only', **NAMES}
    stats = {r: s[split] for r, s in results['routes'].items() if r in names and s.get(split) and s[split]['runs']}
    base = stats.get('capable', {}).get('cost_per_run')
    if not base:
        sys.exit(f'no priced runs of the capable route on {split}: savings are relative to it')
    points = sorted(((100 * (1 - s['cost_per_run'] / base), 100 * s['pass_rate'], r) for r, s in stats.items()), reverse=True)

    fig, ax = plt.subplots(figsize=(11.5, 8.2), dpi=200, facecolor='white')
    fig.subplots_adjust(left=0.08, right=0.9, top=0.85, bottom=0.13)
    ax.grid(axis='y', color=GRID, linewidth=0.75)
    ax.set_axisbelow(True)
    for side in ('top', 'right', 'left'):
        ax.spines[side].set_visible(False)
    ax.spines['bottom'].set_color(AXIS)
    ax.tick_params(colors=MUTED, length=0, labelsize=9.6)
    labels = []
    for x, y, route in points:
        colour = SINGLE if route in ('super', 'capable') else ROUTE
        ax.scatter(x, y, s=62, color=colour, edgecolor='white', linewidth=1.1, zorder=3)
        name = names.get(route, route)
        note = f'{y:.1f}% passed' + ('' if route == 'capable' else f'\n{x:.1f}% savings' if x >= 0 else f'\n{-x:.1f}% more cost')
        labels.append((ax.text(x, y, f'{name}\n{note}', fontsize=10.2, fontweight='bold', alpha=0, linespacing=1.3), name, note))
    ys = [p[1] for p in points]
    ax.set_ylim(10 * (min(ys) // 10) - 5, 10 * (max(ys) // 10) + 15)
    ax.set_yticks([t for t in ax.get_yticks() if t <= 100])
    ax.set_xlim(104, min(-4, points[-1][0] - 12))  # savings shrink to the right
    ax.xaxis.set_major_formatter('{x:.0f}%')
    ax.yaxis.set_major_formatter('{x:.0f}%')
    fig.canvas.draw()
    u = fig.dpi / 72  # pixels per point
    dots = ax.transData.transform([(x, y) for x, y, _ in points])
    placed = []  # each label takes the nearest free place around its point: above or below, left or right
    for (text, name, note), (px, py) in reversed(list(zip(labels, dots))):  # from the right: its labels have the least room
        box = text.get_window_extent()
        w, h = box.width, box.height
        places = [(px + dx - (w if left else 0), py + dy if dy > 0 else py + dy - h)
                  for level in range(7) for dy in (14 * u + level * (h + 8 * u), -14 * u - level * (h + 8 * u))
                  for left, dx in ((False, 6 * u), (True, -6 * u))]
        free = lambda x0, y0: (all(x0 > q[0] + q[2] + 8 * u or x0 + w < q[0] - 8 * u or y0 > q[1] + q[3] + 5 * u or y0 + h < q[1] - 5 * u
                                   for q in placed)
                               and all(not (x0 - 6 * u < qx < x0 + w + 6 * u and y0 - 6 * u < qy < y0 + h + 6 * u) for qx, qy in dots))
        x0, y0 = next((place for place in places if free(*place)), places[0])
        placed.append((x0, y0, w, h))
        ax.annotate('', (px, py), xytext=(min(max(px, x0), x0 + w), y0 if y0 > py else y0 + h), textcoords='figure pixels',
                    xycoords='figure pixels', arrowprops={'arrowstyle': '-', 'color': AXIS, 'linewidth': 0.6})
        ax.annotate(name, (x0, y0 + h), xycoords='figure pixels', va='top', fontsize=10, fontweight='bold', color=INK, zorder=4)
        ax.annotate(note, (x0, y0 + h), xycoords='figure pixels', xytext=(0, -14), textcoords='offset points', va='top',
                    fontsize=8.8, color=MUTED, linespacing=1.25, zorder=4)
    ax.set_xlabel(f'Cost Savings vs. {short} Only', fontsize=11.8, fontweight='bold', color=INK, labelpad=10)
    ax.set_ylabel('Runs Passing All Six Checks', fontsize=11, fontweight='bold', color=INK, labelpad=10)
    runs, tasks = stats['capable']['runs'], stats['capable']['tasks']
    present = [k for k in ('train', 'val', 'test') if results['routes']['capable'].get(k)]
    where = ' and '.join(filter(None, [', '.join(present[:-1]), present[-1]])) if split == 'all' else split
    name = 'cost-accuracy.png' if split == 'all' else f'cost-accuracy-{split}.png'
    fig.text(0.08, 0.94, 'CAD agent: mesh to FreeCAD model', fontsize=22, fontweight='bold', color=INK)
    fig.text(0.08, 0.905, f'{efficient["name"]} and {capable["name"]} · k={runs // tasks} · {tasks} tasks ({where})', fontsize=12, color=MUTED)
    fig.text(0.08, 0.88, 'Model cost at list prices, judge and advisor calls included.', fontsize=10, color=MUTED)
    for x, colour, label in ((0.08, ROUTE, 'Switchyard routing'), (0.25, SINGLE, 'Single model')):
        fig.patches.append(plt.Circle((x + 0.004, 0.037), 0.006, color=colour, transform=fig.transFigure))
        fig.text(x + 0.016, 0.03, label, fontsize=10.2, color=INK)
    fig.savefig(f'{out}/{name}', dpi=200, facecolor='white')

    print(f'| Strategy | Runs passed | Accuracy | Cost per run | Cost savings vs. {short} only |')
    print('| --- | ---: | ---: | ---: | ---: |')
    for x, y, route in points:
        s = stats[route]
        print(f'| {names.get(route, route)} | {s["passed"]}/{s["runs"]} | {y:.1f}% | ${s["cost_per_run"]:.3f} | {x:.1f}% |')


if __name__ == '__main__':
    main(sys.argv[1].rstrip('/'), *sys.argv[2:3])
