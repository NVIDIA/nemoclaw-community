# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Cost against runs passed for each route, one panel per split and one for all runs.

    uv run --with matplotlib --with adjustText python routing/plot.py OUT        (reads OUT/results.json, writes OUT/cost-performance.png)

The bars on the "all" panel are 95% intervals from resampling the tasks (both runs of a task together).
"""
import collections
import random
import sys

import json
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from adjustText import adjust_text

GROUPS = {'One model': ('#2a78d6', ('super', 'capable')),
          'Rule-based route': ('#eb6834', ('auto', 'plan-execute')),
          'Judge-based route': ('#1baf7a', ('task', 'escalation', 'composite', 'advisor')),
          'Random control': ('#8a8983', ('random',))}
INK, MUTED, GRID, SURFACE = '#1f1f1e', '#6b6a65', '#e6e5e0', '#fcfcfb'

def interval(rows: list[dict]) -> tuple[float, float]:
    by_task = collections.defaultdict(list)
    for row in rows:
        by_task[row['task']].append(row['passed'])
    tasks, rates = list(by_task), []
    for _ in range(4000):
        sample = [p for t in random.choices(tasks, k=len(tasks)) for p in by_task[t]]
        rates.append(100 * sum(sample) / len(sample))
    rates.sort()
    return rates[100], rates[3899]


def main(out: str) -> None:
    random.seed(0)
    results = json.load(open(out + '/results.json'))
    fig, axes = plt.subplots(2, 2, figsize=(11, 8.2), sharey=True, facecolor=SURFACE)
    titles = {'all': 'All 72 runs per route', 'train': 'Train (24 runs)', 'val': 'Validation (24 runs)',
              'test': 'Test (24 runs)'}
    for ax, (split, title) in zip(axes.flat, titles.items()):
        ax.set_facecolor(SURFACE)
        ax.grid(color=GRID, linewidth=0.8)
        ax.set_axisbelow(True)
        for side in ('top', 'right'):
            ax.spines[side].set_visible(False)
        for side in ('left', 'bottom'):
            ax.spines[side].set_color(GRID)
        ax.tick_params(colors=MUTED, length=0, labelsize=9)
        labels, points = [], []
        ax.set_title(title, loc='left', fontsize=11, color=INK, fontweight='bold')
        for group, (colour, routes) in GROUPS.items():
            for route in routes:
                s = results['routes'].get(route, {}).get(split)
                if not s:  # a route or split not measured yet
                    continue
                x, y = 100 * s['cost_per_run'], 100 * s['pass_rate']
                if split == 'all':
                    low, high = interval([r for rows in results['runs'][route].values() for r in rows])
                    ax.plot([x, x], [low, high], color=colour, linewidth=1, alpha=0.45, zorder=2)
                ax.scatter(x, y, s=70, color=colour, edgecolor=SURFACE, linewidth=2, zorder=3,
                           label=group if route == routes[0] and split == 'all' else None)
                labels.append(ax.text(x, y, route, fontsize=9, color=INK, zorder=4))
                points.append((x, y))
        ax.margins(x=0.18)
        adjust_text(labels, x=[p[0] for p in points], y=[p[1] for p in points], ax=ax, expand=(1.6, 1.9),
                    arrowprops={'arrowstyle': '-', 'color': MUTED, 'linewidth': 0.6})
    for ax in axes[1]:
        ax.set_xlabel('Model cost per run (US cents, LiteLLM prices)', color=MUTED, fontsize=9)
    for ax in axes[:, 0]:
        ax.set_ylabel('Runs passed (%)', color=MUTED, fontsize=9)
    axes[0, 0].set_ylim(20, 103)
    fig.legend(loc='upper left', ncol=4, frameon=False, fontsize=9, labelcolor=INK, bbox_to_anchor=(0.0, 0.925))
    fig.suptitle('Routing between Nemotron 3.5 Super VL and Claude Opus 5.5: cost against runs passed',
                 x=0.012, ha='left', fontsize=13, color=INK, fontweight='bold')
    fig.text(0.012, 0.935, 'Up and to the left is better. Bars: 95% interval. Each panel has its own cost scale.', color=MUTED, fontsize=9)
    fig.tight_layout(rect=(0, 0, 1, 0.9))
    fig.savefig(out + '/cost-performance.png', dpi=160, facecolor=SURFACE)


if __name__ == '__main__':
    main(sys.argv[1].rstrip('/'))
