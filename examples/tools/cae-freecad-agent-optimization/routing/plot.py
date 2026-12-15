# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Runs passed against cost savings for each route, drawn like NeMo Switchyard's benchmarks.

    uv run --with matplotlib --with adjustText python routing/plot.py OUT [SPLIT]

Reads OUT/results.json (routing/analyze.py), writes OUT/cost-accuracy.png (cost-accuracy-SPLIT.png
for one split) and prints the table. SPLIT is all (default: every split that ran), train, val or test. Savings compare a route's model cost per run with
the capable model alone.
"""
import json
import sys

import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from adjustText import adjust_text

ROUTE, SINGLE = '#76b900', '#f3b700'
INK, MUTED, GRID, AXIS = '#20271f', '#546052', '#e3e7e2', '#aeb8ad'
NAMES = {'random': 'Random', 'auto': 'Stage', 'plan-execute': 'Plan/Execute', 'task': 'LLM classifier',
         'escalation': 'Escalation', 'composite': 'Composite', 'advisor': 'Advisor',
         'opus-first': 'Opus first'}


def main(out: str, split: str = 'all') -> None:
    results = json.load(open(out + '/results.json'))
    efficient, capable = results['models']['super'], results['models']['capable']
    short = capable['short']
    names = {'super': f'{efficient["short"]} only', 'capable': f'{short} only', **NAMES}
    stats = {r: s[split] for r, s in results['routes'].items() if s.get(split) and s[split]['runs']}
    base = stats.get('capable', {}).get('cost_per_run')
    if not base:
        sys.exit(f'no priced runs of the capable route on {split}: savings are relative to it')
    points = sorted(((100 * (1 - s['cost_per_run'] / base), 100 * s['pass_rate'], r) for r, s in stats.items()), reverse=True)

    fig, ax = plt.subplots(figsize=(9.6, 6.55), facecolor='white')
    fig.subplots_adjust(left=0.09, right=0.86, top=0.82, bottom=0.17)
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
        labels.append((ax.text(x, y, f'{name}\n{note}', fontsize=10.8, fontweight='bold', alpha=0, linespacing=1.25), name, note))
    ys = [p[1] for p in points]
    ax.set_ylim(10 * (min(ys) // 10) - 10, 10 * (max(ys) // 10) + 20)
    ax.set_yticks([t for t in ax.get_yticks() if t <= 100])
    ax.set_xlim(104, min(-4, points[-1][0] - 12))  # savings shrink to the right
    ax.xaxis.set_major_formatter('{x:.0f}%')
    ax.yaxis.set_major_formatter('{x:.0f}%')
    adjust_text([t for t, _, _ in labels], x=[p[0] for p in points], y=ys, ax=ax, expand=(1.3, 1.6), force_text=(0.5, 0.8),
                arrowprops={'arrowstyle': '-', 'color': AXIS, 'linewidth': 0.6})
    for text, name, note in labels:  # the placed box, drawn as a bold name over its figures
        box = text.get_window_extent()
        x0, y1 = ax.transData.inverted().transform((box.x0, box.y1))
        ax.annotate(name, (x0, y1), va='top', fontsize=10.8, fontweight='bold', color=INK, zorder=4)
        ax.annotate(note, (x0, y1), xytext=(0, -14), textcoords='offset points', va='top', fontsize=9.1,
                    color=MUTED, linespacing=1.25, zorder=4)
    ax.set_xlabel(f'Cost Savings vs. {short} Only', fontsize=11.8, fontweight='bold', color=INK, labelpad=10)
    ax.set_ylabel('Runs Passing All Six Checks', fontsize=11, fontweight='bold', color=INK, labelpad=10)
    runs, tasks = stats['capable']['runs'], stats['capable']['tasks']
    present = [k for k in ('train', 'val', 'test') if results['routes']['capable'].get(k)]
    where = ' and '.join(filter(None, [', '.join(present[:-1]), present[-1]])) if split == 'all' else split
    name = 'cost-accuracy.png' if split == 'all' else f'cost-accuracy-{split}.png'
    fig.text(0.09, 0.925, 'CAD agent: mesh to FreeCAD model', fontsize=22, fontweight='bold', color=INK)
    fig.text(0.09, 0.885, f'{efficient["name"]} and {capable["name"]} · k={runs // tasks} · {tasks} tasks ({where})', fontsize=12, color=MUTED)
    fig.text(0.09, 0.855, 'Model cost at list prices, judge and advisor calls included.', fontsize=10, color=MUTED)
    for x, colour, label in ((0.09, ROUTE, 'Switchyard routing'), (0.27, SINGLE, 'Single model')):
        fig.patches.append(plt.Circle((x + 0.004, 0.047), 0.006, color=colour, transform=fig.transFigure))
        fig.text(x + 0.016, 0.04, label, fontsize=10.2, color=INK)
    fig.savefig(f'{out}/{name}', dpi=200, facecolor='white')

    print(f'| Strategy | Runs passed | Accuracy | Cost per run | Cost savings vs. {short} only |')
    print('| --- | ---: | ---: | ---: | ---: |')
    for x, y, route in points:
        s = stats[route]
        print(f'| {names.get(route, route)} | {s["passed"]}/{s["runs"]} | {y:.1f}% | ${s["cost_per_run"]:.3f} | {x:.1f}% |')


if __name__ == '__main__':
    main(sys.argv[1].rstrip('/'), *sys.argv[2:3])
