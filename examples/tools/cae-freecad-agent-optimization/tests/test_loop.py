# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Tests for the keep rule (loop/summary.py), the eval's consistency and the routing cost."""

import ast
import io
import json
import os
import re
import subprocess
import sys
import tempfile
import tomllib
import unittest
from contextlib import redirect_stdout
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT), str(ROOT / 'loop'), str(ROOT / 'routing'), str(ROOT / 'evals' / 'generator')]
import analyze  # noqa: E402
import prove  # noqa: E402
import summary  # noqa: E402

CHECKS = ['valid', 'sketch_tree', 'editable', 'compact', 'surface_match', 'iou']
TASKS = ['train-revolved-01', 'train-shell-01']


def job(runs: list[tuple[str, list[str]]], missing: int = 0, void: int = 0) -> str:
    """A Harbor job folder: one trial per (task, passed checks); `void` more lost to the gateway."""
    root = Path(tempfile.mkdtemp())
    (root / 'result.json').write_text(json.dumps({'n_total_trials': len(runs) + void + missing}))
    lost = [(TASKS[0], [])] * void
    for n, (task, passed) in enumerate(runs + lost):
        trial = root / f'{task}__{n}'
        (trial / 'verifier').mkdir(parents=True)
        (trial / 'verifier' / 'reward.txt').write_text('1.0\n' if len(passed) == len(CHECKS) else '0.5\n')
        (trial / 'verifier' / 'results').write_text(''.join(f"{c}\t{'PASS' if c in passed else 'FAIL'}\n" for c in CHECKS))
        (trial / 'verifier' / 'metrics.json').write_text('{"iou": 0.95}')
        (trial / 'agent').mkdir()
        (trial / 'agent' / 'outcome.json').write_text(json.dumps({'ended': 'gateway' if n >= len(runs) else 'done'}))
    return str(root)


def function(path: str, name: str, **names):
    """One function of a file that imports what only its container has (FreeCAD, the agent runtime)."""
    source = (ROOT / path).read_text()
    node = next(n for n in ast.parse(source).body if isinstance(n, ast.FunctionDef) and n.name == name)
    exec(ast.get_source_segment(source, node), names)
    return names[name]


def decide(*jobs: str) -> tuple[dict, str]:
    """summary.py's printed summary and its last line (the decision), or the message it stops with."""
    out = io.StringIO()
    try:
        with mock.patch.object(sys, 'argv', ['summary.py', *jobs]), redirect_stdout(out):
            summary.main()
        text, last = out.getvalue(), out.getvalue().strip().splitlines()[-1]
    except SystemExit as stop:
        text, last = out.getvalue(), str(stop.code)
    return json.loads(text[:text.rindex('}') + 1]), last


class KeepRuleTest(unittest.TestCase):
    ALL, FIVE, FOUR = CHECKS, CHECKS[:5], CHECKS[:4]

    def runs(self, first: list[str], second: list[str]) -> str:
        return job([(TASKS[0], first), (TASKS[1], second)])

    def test_summary_of_one_job(self):
        s, _ = decide(self.runs(self.ALL, self.FOUR))
        self.assertEqual((s['runs'], s['passed'], s['checks'], s['of'], s['void'], s['missing']), (2, 1, 10, 12, 0, 0))
        self.assertEqual(s['per_family_passed'], {'revolved': '1/1', 'shell': '0/1'})

    def test_more_runs_passed_is_kept_even_with_fewer_checks(self):
        _, last = decide(self.runs(self.ALL, []), self.runs(self.FIVE, self.FIVE))
        self.assertTrue(last.startswith('KEEP'), last)

    def test_fewer_runs_passed_is_dropped_even_with_more_checks(self):
        _, last = decide(self.runs(self.FIVE, self.FIVE), self.runs(self.ALL, []))
        self.assertTrue(last.startswith('DROP'), last)

    def test_same_runs_and_more_checks_is_kept(self):
        _, last = decide(self.runs(self.ALL, self.FIVE), self.runs(self.ALL, self.FOUR))
        self.assertTrue(last.startswith('KEEP'), last)

    def test_same_runs_and_same_checks_is_dropped(self):
        _, last = decide(self.runs(self.ALL, self.FOUR), self.runs(self.ALL, self.FOUR))
        self.assertTrue(last.startswith('DROP'), last)

    def test_same_runs_and_a_check_passing_less_often_is_dropped(self):
        # One more check in total, but `valid` passes once less than in the base.
        _, last = decide(self.runs(self.ALL, CHECKS[1:]), self.runs(self.ALL, self.FOUR))
        self.assertTrue(last.startswith('DROP') and 'valid' in last, last)

    def test_void_runs_are_left_out_and_stop_the_decision(self):
        s, last = decide(job([(TASKS[0], self.ALL)], void=1))
        self.assertEqual((s['runs'], s['void']), (1, 1))
        self.assertTrue(last.startswith('INCOMPLETE'), last)

    def test_missing_runs_stop_the_decision(self):
        _, last = decide(job([(TASKS[0], self.ALL)], missing=1))
        self.assertTrue(last.startswith('INCOMPLETE'), last)

    def test_incomplete_base_stops_the_decision(self):
        _, last = decide(self.runs(self.ALL, self.ALL), job([(TASKS[0], self.ALL)], void=1))
        self.assertTrue(last.startswith('INCOMPLETE'), last)

    def test_different_tasks_give_no_decision(self):
        _, last = decide(job([(TASKS[0], self.ALL), (TASKS[0], self.ALL)]), self.runs(self.ALL, self.ALL))
        self.assertTrue(last.startswith('NO DECISION'), last)


class EvalTest(unittest.TestCase):
    SPLITS = json.loads((ROOT / 'evals' / 'splits.json').read_text())['tasks']
    TASKS = sorted(p for split in ('train', 'val', 'test') for p in (ROOT / 'evals' / split).iterdir() if p.is_dir())

    EXTRA = sorted(p.name for p in (ROOT / 'evals' / 'extra').iterdir() if p.is_dir())

    def test_tasks_per_split_all_with_a_family(self):
        for split, n in (('train', 12), ('val', 12), ('test', 8)):
            self.assertEqual(sum(t.parent.name == split for t in self.TASKS), n, split)
        self.assertEqual(sorted(self.SPLITS), sorted([t.name for t in self.TASKS] + self.EXTRA))
        self.assertTrue(all(v.get('family') for v in self.SPLITS.values()))

    def test_every_split_holds_the_same_families(self):
        families = {split: {self.SPLITS[t.name]['family'] for t in self.TASKS if t.parent.name == split}
                    for split in ('train', 'val', 'test')}
        self.assertEqual(families['train'], families['val'])
        self.assertEqual(families['test'], families['train'])

    def test_every_task_is_complete(self):
        instruction = (self.TASKS[0] / 'instruction.md').read_text()
        for task in self.TASKS:
            with self.subTest(task=task.name):
                toml = tomllib.loads((task / 'task.toml').read_text())
                self.assertEqual(toml['task']['name'], f'nvidia/{task.name}')
                self.assertEqual(toml['metadata'], {'split': task.parent.name, 'family': self.SPLITS[task.name]['family']})
                self.assertEqual(toml['environment']['env']['CAD_AGENT_TIMEOUT'], '600')
                self.assertGreater(toml['agent']['timeout_sec'], 600)  # Harbor's limit is the backstop
                self.assertEqual(toml['verifier']['network_mode'], 'no-network')
                self.assertEqual((task / 'instruction.md').read_text(), instruction)
                for part in ('environment/Dockerfile', 'environment/reference.obj.gz', 'tests/Dockerfile', 'tests/test.sh',
                             'tests/reference.obj.gz', 'solution/solve.sh', 'solution/reference-solution.FCStd', 'README.md'):
                    self.assertTrue((task / part).exists(), part)
                expected = json.loads((task / 'tests' / 'expected.json').read_text())
                self.assertTrue(all(expected[count] > 0 for count in ('faces', 'features', 'geometry')))

    def test_the_grader_has_the_six_checks_and_weights_that_sum_to_one(self):
        source = (ROOT / 'evals' / 'verifier' / 'check.py').read_text()
        weights = dict((name, float(weight)) for name, weight in
                       re.findall(r"'(\w+)': ([\d.]+)", re.search(r'WEIGHTS = \{(.*?)\}', source).group(1)))
        self.assertEqual(list(weights), CHECKS)
        self.assertAlmostEqual(sum(weights.values()), 1.0)


class ProofTest(unittest.TestCase):
    GOOD, EMPTY = {'reward': 1.0, 'failed': [], 'exception': None}, {'reward': 0.0, 'failed': CHECKS, 'exception': None}
    WRONG = {'missing-feature': ['surface_match', 'iou'], 'scripted-shape': ['sketch_tree', 'editable', 'compact'],
             'wrapped-shape': ['sketch_tree', 'editable', 'compact'], 'dead-dimensions': ['editable'],
             'block-pinned': ['sketch_tree', 'editable']}

    def proven(self, reward: float | None = 0.5, **failed: list[str]) -> bool:
        models = {name: {'reward': reward, 'failed': checks} for name, checks in (self.WRONG | failed).items()}
        return all(prove.criteria({'nop': self.EMPTY, 'oracle': self.GOOD, 'models': models}).values())

    def test_each_wrong_model_failing_its_checks_is_a_proof(self):
        self.assertTrue(self.proven())

    def test_a_wrong_model_failing_only_another_check_is_no_proof(self):
        self.assertFalse(self.proven(**{'dead-dimensions': ['iou']}))

    def test_a_static_solid_passing_a_check_that_needs_sketches_is_no_proof(self):
        for name in ('scripted-shape', 'wrapped-shape'):
            for kept in ('editable', 'compact'):
                self.assertFalse(self.proven(**{name: ['sketch_tree', kept]}), (name, kept))

    def test_a_wrong_model_with_no_grade_is_no_proof(self):
        self.assertFalse(self.proven(reward=None))


class StudyStampTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.out = self.root / 'out'
        self.agent = self.root / 'agent'
        self.agent.mkdir()
        (self.agent / 'AGENTS.md').write_text('an agent')
        self.routes = self.root / 'routes.toml'
        self.config = (ROOT / 'routing' / 'routes.toml').read_text()
        self.routes.write_text(self.config)
        # Stub both health checks. With no route arguments the runner never starts a job.
        curl = self.root / 'curl'
        curl.write_text('#!/bin/sh\nexit 0\n')
        curl.chmod(0o700)

    def stamp(self, routes: Path, *, succeeds: bool = True):
        env = os.environ | {'ROUTES': str(routes), 'PATH': str(self.root) + os.pathsep + os.environ['PATH']}
        run = subprocess.run([ROOT / 'routing/run.sh', self.agent, self.out], env=env, capture_output=True,
                             text=True, check=False, timeout=20)
        self.assertEqual(run.returncode == 0, succeeds, run.stdout + run.stderr)
        if not succeeds:
            self.assertIn('STOP', run.stdout + run.stderr)

    def test_a_changed_route_under_the_same_id_stops_the_study(self):
        self.stamp(self.routes)
        self.stamp(self.routes)
        self.routes.write_text(self.config.replace('base_threshold = 0.5', 'base_threshold = 0.9'))
        self.stamp(self.routes, succeeds=False)

    def test_symlink_tracks_the_contents_of_the_routes_file(self):
        link = self.root / 'current.toml'
        link.symlink_to(self.routes)
        self.stamp(link)
        self.routes.write_text(self.config.replace('base_threshold = 0.5', 'base_threshold = 0.9'))
        self.stamp(link, succeeds=False)
        self.routes.unlink()
        self.stamp(link, succeeds=False)

    def test_missing_routes_cannot_create_a_study(self):
        self.stamp(self.root / 'missing.toml', succeeds=False)
        self.assertFalse((self.out / 'study').exists())

    def test_invalid_routes_cannot_create_a_study(self):
        for data in ('[targets', '[targets.super]\nid = "super"'):
            with self.subTest(data=data):
                self.routes.write_text(data)
                self.stamp(self.routes, succeeds=False)
                self.assertFalse((self.out / 'study').exists())

    def test_old_studies_can_be_analyzed_but_cannot_resume_without_saved_targets(self):
        self.out.mkdir()
        (self.out / 'study').write_text('12345678 9012 runs 1\n')
        model = 'openai-openai-gpt-6-sol'
        self.routes.write_text(self.config.replace('aws-anthropic-bedrock-claude-opus-5-5', model))
        with mock.patch.dict(os.environ, ROUTES=str(self.routes)):
            self.assertEqual(analyze.study_targets(self.out)['capable'], model)
        self.stamp(self.routes, succeeds=False)

    def test_analysis_uses_the_original_custom_target(self):
        model = 'openai-openai-gpt-6-sol'
        self.routes.write_text(self.config.replace('aws-anthropic-bedrock-claude-opus-5-5', model))
        self.stamp(self.routes)
        self.assertNotIn('base_url', (self.out / 'study').read_text())
        self.routes.write_text(self.config)
        self.stamp(self.routes, succeeds=False)
        self.routes.unlink()
        train = self.out / 'task' / 'train'
        train.parent.mkdir()
        Path(job([(TASKS[0], CHECKS)])).rename(train)
        (train / f'{TASKS[0]}__0/agent/outcome.json').write_text('{"ended":"done","session":"s1"}')
        log = self.out / 'routing.jsonl'
        log.write_text(json.dumps(dict(model=model, session_id='s1', tier='capable', prompt_tokens=1000, completion_tokens=100)))
        with mock.patch.dict(os.environ, ROUTES=str(self.routes)), redirect_stdout(io.StringIO()):
            analyze.main(str(self.out), str(log))
        report = json.loads((self.out / 'results.json').read_text())
        self.assertEqual(report['models']['capable']['name'], analyze.PRICES[model]['name'])
        self.assertEqual(report['routes']['task']['all']['capable_share_of_calls'], 1.0)


class GraderTest(unittest.TestCase):
    def test_opposite_changes_to_one_length_count_once(self):
        import numpy as np
        distinct = function('evals/verifier/check.py', 'distinct', np=np)
        longer, wider = np.array([1.0, 0.0]), np.array([0.0, 1.0])
        self.assertEqual(distinct([longer, -longer]), 1)
        self.assertEqual(distinct([longer, wider]), 2)


class GatewayLossTest(unittest.TestCase):
    def test_overlapping_waits_and_stalls_count_once(self):
        covered = function('harness/run_agent.py', 'covered')
        self.assertEqual(covered([(0, 60), (10, 70)]), 70)   # a retry wait in one subagent, a stall in another
        self.assertEqual(covered([(0, 60), (100, 160)]), 120)


class RoutingCostTest(unittest.TestCase):
    PRICE = {'input': 4e-6, 'output': 2e-5, 'cached_input': 2e-7, 'cache_write': 5e-6}

    def cost(self, price: dict, **tokens: int) -> float:
        with mock.patch.dict(analyze.PRICES, {'m': price}):
            return analyze.cost({'model': 'm', 'prompt_tokens': 0, 'completion_tokens': 0, **tokens})

    def test_cached_written_and_plain_input_have_their_own_rates(self):
        cost = self.cost(self.PRICE, prompt_tokens=1000, cached_tokens=600, cache_creation_tokens=300, completion_tokens=50)
        self.assertAlmostEqual(cost, 100 * 4e-6 + 600 * 2e-7 + 300 * 5e-6 + 50 * 2e-5)

    def test_a_model_with_no_cache_prices_is_charged_the_input_rate(self):
        cost = self.cost({'input': 1e-6, 'output': 2e-6, 'cached_input': None}, prompt_tokens=1000, cached_tokens=600,
                         cache_creation_tokens=300)
        self.assertAlmostEqual(cost, 1000 * 1e-6)

    def analysis(self, runs: list[tuple[str, list[str]]], log: str = '', **lost: int) -> tuple[str, str]:
        """analyze.py on one route's train job: what it stops with, and results.json afterwards."""
        out = Path(tempfile.mkdtemp())
        (out / 'route').mkdir()
        Path(job(runs, **lost)).rename(out / 'route' / 'train')
        (out / 'results.json').write_text('before')
        (out / 'routing.jsonl').write_text(log)
        with self.assertRaises(SystemExit) as stop, redirect_stdout(io.StringIO()):
            analyze.main(str(out), str(out / 'routing.jsonl'))
        return str(stop.exception.code), (out / 'results.json').read_text()

    def test_missing_runs_stop_the_analysis_and_keep_the_results(self):
        stop, results = self.analysis([(TASKS[0], CHECKS)], missing=7)
        self.assertTrue(stop.startswith('INCOMPLETE'), stop)
        self.assertEqual(results, 'before')

    def test_runs_with_no_calls_in_the_log_stop_the_analysis_and_keep_the_results(self):
        stop, results = self.analysis([(TASKS[0], CHECKS)])
        self.assertTrue(stop.startswith('no model calls'), stop)
        self.assertEqual(results, 'before')

    def test_every_target_of_the_routes_has_a_price(self):
        targets = tomllib.loads((ROOT / 'routing' / 'routes.toml').read_text())['targets']
        self.assertLessEqual({t['id'] for t in targets.values()}, set(analyze.PRICES))


if __name__ == '__main__':
    unittest.main()
