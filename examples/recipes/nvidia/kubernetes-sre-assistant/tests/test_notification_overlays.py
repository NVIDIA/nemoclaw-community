# SPDX-FileCopyrightText: Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES. All rights reserved.
# SPDX-License-Identifier: Apache-2.0

"""Runtime x Slack x email overlays render, and example files carry no sensitive data."""
import json
from pathlib import Path
import re
import subprocess
import unittest

import yaml

CHART = Path(__file__).resolve().parents[1]
SLACK_SET = ['--set', 'deployer.agent.slack.enabled=true',
             '--set', 'deployer.agent.slack.allowedUsers[0]=U0123456789',
             '--set', 'deployer.agent.slack.allowedChannels[0]=C0123456789',
             '--set', 'deployer.agent.slack.secretRef.name=sre-slack']
OFFLINE = ['--api-versions', 'agents.x-k8s.io/v1alpha1', '--api-versions', 'security.openshift.io/v1',
           '--set', 'deployer.openshell.server.openshift.gatewayUid.value=1001200001',
           '--set', 'deployer.openshell.server.openshift.sandboxUid.value=1001200002',
           '--set', 'autoheal.notifications.email.smtpHost=smtp.example.invalid',
           '--set', 'autoheal.notifications.email.to[0]=sre@example.invalid',
           '--set', 'autoheal.notifications.slack.channel=C0123456789',
           '--set', 'autoheal.agentConfig.storage.metrics.url=https://prometheus.example.invalid',
           '--set', 'autoheal.agentConfig.storage.metrics.cluster_value=test']
EXAMPLES = sorted(CHART.glob('values-*.example.yaml'))
SENSITIVE = re.compile(r'xox[bapr]-|xapp-|hooks\.slack\.com/services|nvapi-|ghp_|glpat-|AKIA[0-9A-Z]{12}|'
                       r'BEGIN [A-Z ]*PRIVATE KEY|[A-Za-z0-9._%+-]+@(?!example\.(invalid|com))[A-Za-z0-9.-]+\.[a-z]{2,}')


class NotificationOverlayTest(unittest.TestCase):
    def render(self, *files, extra=()):
        args = ['helm', 'template', 'sre', str(CHART), *OFFLINE]
        for name in ('values-openshift.yaml', *files):
            args += ['-f', str(CHART / name)]
        return subprocess.run([*args, *extra], capture_output=True, text=True)

    def docs(self, result):
        self.assertEqual(result.returncode, 0, result.stderr[-1500:])
        return [d for d in yaml.safe_load_all(result.stdout) if d]

    def autoheal_config(self, docs):
        for doc in docs:
            if doc.get('kind') == 'ConfigMap' and doc['metadata']['name'].endswith('autoheal-config'):
                return json.loads(doc['data']['config.json'])
        self.fail('autoheal config not rendered')

    def test_nemoclaw_default_with_email_and_slack_notifications(self):
        docs = self.docs(self.render('values-notifications.example.yaml'))
        notifications = self.autoheal_config(docs)['notify']
        self.assertTrue(notifications['slack']['enabled'])
        self.assertTrue(notifications['email']['enabled'])
        self.assertEqual(notifications['email']['smtp_host'], 'smtp.example.invalid')
        self.assertEqual(notifications['email']['password_env'], 'SRE_AUTOHEAL_SMTP_PASSWORD')
        self.assertEqual(notifications['slack']['channel'], 'C0123456789')
        self.assertNotIn('openclaw-sandbox', json.dumps(docs, default=str))

    def test_openclaw_runtime_with_slack_chat_email_and_autoheal_slack(self):
        docs = self.docs(self.render('values-slack.example.yaml', 'values-openclaw.example.yaml',
                                     'values-notifications.example.yaml'))
        self.assertIn('openclaw-sandbox', json.dumps(docs, default=str))
        notifications = self.autoheal_config(docs)['notify']
        self.assertTrue(notifications['email']['enabled'] and notifications['slack']['enabled'])

    def test_storage_metrics_access_is_opt_in_read_only_binding(self):
        def bindings(*files, extra=()):
            docs = self.docs(self.render(*files, extra=extra))
            return [d for d in docs if d.get('kind') == 'ClusterRoleBinding'
                    and d['metadata']['name'].endswith('-storage-metrics')]
        self.assertEqual(bindings('values-notifications.example.yaml',
                                  extra=['--set', 'autoheal.rbac.storageMetrics.clusterRole=']), [])
        found = bindings('values-notifications.example.yaml')
        self.assertEqual(len(found), 1)
        self.assertEqual(found[0]['roleRef']['name'], 'cluster-monitoring-view')
        self.assertEqual(found[0]['subjects'][0]['kind'], 'ServiceAccount')
        self.assertEqual(bindings('values-slack.example.yaml'), [])  # disabled storage -> nothing granted

    def test_email_and_slack_credentials_are_secret_references_never_values(self):
        docs = self.docs(self.render('values-notifications.example.yaml'))
        seen = {}
        for doc in docs:
            if doc.get('kind') != 'Deployment':
                continue
            for container in doc['spec']['template']['spec']['containers']:
                for env in container.get('env', []):
                    if env['name'].startswith(('SRE_AUTOHEAL_SMTP_', 'SRE_AUTOHEAL_SLACK_')):
                        seen[env['name']] = env
        self.assertIn('SRE_AUTOHEAL_SMTP_PASSWORD', seen)
        self.assertIn('SRE_AUTOHEAL_SLACK_BOT_TOKEN', seen)
        for name, env in seen.items():
            with self.subTest(env=name):
                self.assertNotIn('value', env)
                self.assertIn('secretKeyRef', env['valueFrom'])

    def test_example_overlays_contain_no_secrets_or_real_addresses(self):
        self.assertTrue(EXAMPLES)
        for path in EXAMPLES:
            with self.subTest(file=path.name):
                text = path.read_text()
                self.assertIsNone(SENSITIVE.search(text), SENSITIVE.search(text))
                data = yaml.safe_load(text)
                email = data.get('autoheal', {}).get('notifications', {}).get('email')
                if email:
                    self.assertEqual((email['smtpHost'], email['from'], email['to']), ('', '', []))


if __name__ == '__main__':
    unittest.main()
