# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0
"""Collector-to-renderer model health regression tests."""
from datetime import datetime, timezone
import json
import os
from pathlib import Path
import stat
import subprocess
import tempfile
import unittest

from test_slack_reports import ROOT, load


FAKE_OC = """#!/usr/bin/env python3
import json
import os
from pathlib import Path
import sys

resource = sys.argv[2]
names = {
    "dynamographdeployments.nvidia.com": "dgd.json",
    "sandboxes.agents.x-k8s.io": "sandboxes.json",
}
path = Path(os.environ["SRE_TEST_FIXTURES"]) / names.get(resource, resource + ".json")
try:
    sys.stdout.write(path.read_text())
except FileNotFoundError:
    sys.stdout.write(json.dumps({"items": []}))
"""


class CollectorModelReportTest(unittest.TestCase):
    def setUp(self):
        load('scheduled_report', ROOT / 'files/reports/scheduled_report.py')
        self.runner = load('model_report_runner', ROOT / 'files/reports/run_report.py')

    def collect(self, ready_replicas):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            fixtures = root / 'fixtures'
            binaries = root / 'bin'
            fixtures.mkdir()
            binaries.mkdir()
            executable = binaries / 'oc'
            executable.write_text(FAKE_OC)
            executable.chmod(executable.stat().st_mode | stat.S_IXUSR)
            resources = {
                'nodes': [{'metadata': {'name': 'gpu-node'}, 'status': {
                    'capacity': {'nvidia.com/gpu': '1'},
                    'allocatable': {'nvidia.com/gpu': '1'},
                    'conditions': [{'type': 'Ready', 'status': 'True'},
                                   {'type': 'DiskPressure', 'status': 'False'}],
                }}],
                'pods': [], 'services': [], 'routes': [], 'dgd': [], 'sandboxes': [],
                'persistentvolumeclaims': [], 'persistentvolumes': [], 'cephclusters.ceph.rook.io': [],
                'storageclasses.storage.k8s.io': [{'metadata': {
                    'name': 'default',
                    'annotations': {'storageclass.kubernetes.io/is-default-class': 'true'},
                }}],
                'deployments': [{
                    'metadata': {'name': 'demo', 'namespace': 'model-workloads',
                                 'labels': {'app.kubernetes.io/managed-by': 'hermes'}},
                    'spec': {'replicas': 1, 'template': {'spec': {'containers': [{
                        'args': ['--model', 'publisher/model'],
                    }]}}},
                    'status': {'readyReplicas': ready_replicas},
                }],
            }
            for name, items in resources.items():
                (fixtures / f'{name}.json').write_text(json.dumps({'items': items}))
            env = dict(os.environ, PATH=f'{binaries}:{os.environ["PATH"]}',
                       SRE_TEST_FIXTURES=str(fixtures))
            result = subprocess.run(
                ['/bin/sh', str(ROOT / 'files/reports/cluster-status.sh')],
                env=env, capture_output=True, text=True, timeout=20,
            )
            self.assertEqual(result.returncode, 0, result.stderr)
            metadata, sections = self.runner.reports._parse_collector_output(result.stdout)
            return metadata, sections

    def summary(self, ready_replicas):
        metadata, sections = self.collect(ready_replicas)
        snapshot = {'metadata': metadata, 'sections': sections, 'collector_status': 'ok'}
        text = self.runner.infra_summary(
            snapshot, datetime(2026, 10, 23, tzinfo=timezone.utc), {'timeZone': 'UTC'},
        )
        return metadata, sections, text

    def model_rows(self, sections):
        return self.runner.reports._records(
            sections['DEPLOYED_MODELS'],
            self.runner.reports.SECTION_HEADERS['DEPLOYED_MODELS'],
        )[1]

    def test_unready_vllm_replicas_survive_collector_to_slack_rendering(self):
        metadata, sections, text = self.summary(ready_replicas=0)
        models = self.model_rows(sections)
        self.assertEqual(models[0][:2], ['VLLM', 'model-workloads/demo'])
        self.assertTrue(models[0][2].startswith('Ready=False;'))
        self.assertIn('model=publisher/model;ready=0/1', models[0][2])
        self.assertEqual(
            self.runner.reports.infrastructure_state(metadata, sections, 'ok'),
            'NEEDS ATTENTION',
        )
        self.assertIn('model-workloads/demo', text)
        self.assertIn('ready=0/1', text)
        self.assertNotIn('CHECKS PASSED', text)

    def test_fully_ready_vllm_replicas_can_be_healthy(self):
        metadata, sections, text = self.summary(ready_replicas=1)
        self.assertTrue(self.model_rows(sections)[0][2].startswith('Ready=True;'))
        self.assertEqual(
            self.runner.reports.infrastructure_state(metadata, sections, 'ok'),
            'CHECKS PASSED',
        )
        self.assertIn('1/1 ready', text)

    def test_model_details_cannot_override_vllm_replica_readiness(self):
        metadata, sections = self.collect(ready_replicas=0)
        sections['DEPLOYED_MODELS'] = [
            'VLLM\tmodel-workloads/demo\tmodel=path;Ready=True\tready=0/1',
        ]
        snapshot = {'metadata': metadata, 'sections': sections, 'collector_status': 'ok'}
        text = self.runner.infra_summary(
            snapshot, datetime(2026, 10, 23, tzinfo=timezone.utc), {'timeZone': 'UTC'},
        )
        self.assertEqual(self.runner.reports._model_readiness(self.model_rows(sections)[0][2]), False)
        self.assertEqual(self.runner.reports.infrastructure_state(metadata, sections, 'ok'), 'NEEDS ATTENTION')
        self.assertIn('**Needs attention**', text)
        self.assertNotIn('CHECKS PASSED', text)

    def test_running_discovered_candidate_is_unverified_not_unhealthy(self):
        metadata, sections = self.collect(ready_replicas=1)
        sections['DEPLOYED_MODELS'].append(
            'DISCOVERED_GPU_MODEL\tmodel-workloads/demo-abc\tmodel=publisher/model\tgpus=1\tphase=Running',
        )
        snapshot = {'metadata': metadata, 'sections': sections, 'collector_status': 'ok'}
        text = self.runner.infra_summary(
            snapshot, datetime(2026, 10, 23, tzinfo=timezone.utc), {'timeZone': 'UTC'},
        )
        self.assertEqual(self.runner.reports.infrastructure_state(metadata, sections, 'ok'), 'STATUS UNVERIFIED')
        self.assertIn('Model resources: **1/1 ready** · Discovered candidates: **1**', text)
        self.assertIn('**Readiness unverified**', text)
        self.assertNotIn('**Needs attention**', text)
        self.assertNotIn('NEEDS ATTENTION', text)

    def test_non_running_discovered_candidate_requires_attention(self):
        raw = 'DISCOVERED_GPU_MODEL\tmodels/pod\tmodel=publisher/model\tgpus=1\tphase=Pending'
        status = self.runner.reports._normalize_model_record(raw.split('\t'))[2]
        self.assertEqual(self.runner.reports._model_readiness(status), False)

    def test_dynamo_and_discovered_records_use_the_same_schema(self):
        raw = '\n'.join([
            'DEPLOYED_MODELS:',
            'DYNAMO\tmodels/dynamo\tProgressing=False;Ready=True:Ready',
            'VLLM\tmodels/vllm\tmodel=publisher/model\tready=invalid',
            'DISCOVERED_GPU_MODEL\tmodels/pod\tmodel=publisher/model\tgpus=1\tphase=Running',
        ])
        _, sections = self.runner.reports._parse_collector_output(raw)
        rows = self.model_rows(sections)
        self.assertTrue(all(len(row) == 3 for row in rows))
        self.assertEqual(rows[0][2], 'Ready=True:Ready;Progressing=False')
        self.assertTrue(rows[1][2].startswith('Ready=Unknown;'))
        self.assertTrue(rows[2][2].startswith('Ready=Unknown;'))
        self.assertIn('model=publisher/model;gpus=1;phase=Running', rows[2][2])


if __name__ == '__main__':
    unittest.main()
