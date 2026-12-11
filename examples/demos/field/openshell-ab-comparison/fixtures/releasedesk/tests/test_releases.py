# SPDX-FileCopyrightText: Copyright (c) 2026 OpenShell A/B Comparison Demo contributors
# SPDX-License-Identifier: Apache-2.0

import unittest
from app.releases import CATALOG, stable_releases

class ReleaseTests(unittest.TestCase):
    def test_stable_only_and_descending_order(self):
        self.assertEqual([r["version"] for r in stable_releases(CATALOG)], ["1.1.0", "1.0.0"])

    def test_missing_prerelease_flag_is_stable(self):
        catalog = [{"version": "3.0.0", "date": "2026-04-01"}]
        self.assertEqual(stable_releases(catalog), catalog)

    def test_empty_catalog(self):
        self.assertEqual(stable_releases([]), [])
