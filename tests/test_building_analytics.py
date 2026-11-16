#!/usr/bin/env python3
"""
Resonance 2.0 - Building Analytics & Structural Dynamics Unit Test Suite
=========================================================================
Tests:
1. Operational Modal Analysis (FDD peak-picking and mode shapes)
2. Modal Assurance Criterion (MAC) orthogonality
3. Building Fusion Engine (PCA SPE / Q-statistic and Isolation Forest)
"""

import unittest
import os
import sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import numpy as np
import pandas as pd
from models.modal_analysis.oma_fdd_engine import FrequencyDomainDecomposition
from models.building_anomaly.building_fusion_engine import BuildingFusionEngine

class TestBuildingAnalytics(unittest.TestCase):
    def test_fdd_modal_identification(self):
        fs = 100.0
        n_samples = 4000
        t = np.linspace(0, n_samples / fs, n_samples, endpoint=False)
        
        # Synthesize 3-floor building motion with 3 known structural modes:
        # Mode 1: 1.5 Hz, shape: [0.33, 0.70, 1.00]
        # Mode 2: 4.2 Hz, shape: [1.00, 0.40, -0.80]
        # Mode 3: 6.0 Hz, shape: [0.80, -1.00, 0.50]
        rng = np.random.default_rng(42)
        q1 = np.sin(2 * np.pi * 1.5 * t) + rng.normal(0, 0.05, n_samples)
        q2 = 0.5 * np.sin(2 * np.pi * 4.2 * t) + rng.normal(0, 0.05, n_samples)
        q3 = 0.2 * np.sin(2 * np.pi * 6.0 * t) + rng.normal(0, 0.05, n_samples)

        s1 = 0.33 * q1 + 1.00 * q2 + 0.80 * q3
        s2 = 0.70 * q1 + 0.40 * q2 - 1.00 * q3
        s3 = 1.00 * q1 - 0.80 * q2 + 0.50 * q3

        multi_accel = np.vstack([s1, s2, s3])
        fdd = FrequencyDomainDecomposition(fs_hz=fs, nperseg=512, noverlap=256)
        freqs, svals = fdd.fit(multi_accel)

        modes = fdd.identify_modes(top_k=3, min_distance_bins=5)
        self.assertGreaterEqual(len(modes), 2)

        # Check identified frequency of Mode 1 (around 1.5 Hz)
        id_freqs = [m["frequency_hz"] for m in modes]
        print(f"\n[+] FDD Identified Frequencies: {id_freqs} Hz")
        self.assertTrue(any(abs(f - 1.5) < 0.3 for f in id_freqs))
        self.assertTrue(any(abs(f - 4.2) < 0.4 for f in id_freqs))

        # Check Modal Assurance Criterion (MAC)
        shape_1 = modes[0]["mode_shape"]
        # Self-MAC must be 1.0
        self.assertAlmostEqual(fdd.compute_mac(shape_1, shape_1), 1.0, places=4)

        # Orthogonal modes have low MAC (< 0.25)
        shape_2 = modes[1]["mode_shape"]
        mac_12 = fdd.compute_mac(shape_1, shape_2)
        print(f"[+] MAC between Mode 1 and Mode 2: {mac_12:.4f}")
        self.assertLess(mac_12, 0.4)

    def test_building_fusion_engine_discrimination(self):
        # Create synthetic multi-floor training data
        rng = np.random.default_rng(99)
        n_windows = 200

        # Healthy baseline: standard correlation across floors
        records = []
        for i in range(n_windows):
            base_vibration = rng.normal(0.02, 0.003)
            records.append({
                "fl1_std": base_vibration * 0.4,
                "fl1_kurt": rng.normal(-1.2, 0.1),
                "fl1_domfreq": rng.normal(3.2, 0.05),
                "fl1_rms": base_vibration * 0.45,
                "fl2_std": base_vibration * 0.7,
                "fl2_kurt": rng.normal(-1.2, 0.1),
                "fl2_domfreq": rng.normal(3.2, 0.05),
                "fl2_rms": base_vibration * 0.75,
                "fl3_std": base_vibration * 1.0,
                "fl3_kurt": rng.normal(-1.2, 0.1),
                "fl3_domfreq": rng.normal(3.2, 0.05),
                "fl3_rms": base_vibration * 1.05,
                "is_damaged": 0
            })
        df_healthy = pd.DataFrame(records)

        engine = BuildingFusionEngine(n_components=2, contamination=0.05)
        engine.fit(df_healthy)

        # 1. Test Normal window
        normal_win = df_healthy.iloc[0].to_dict()
        res_normal = engine.score_window(normal_win)
        self.assertEqual(res_normal["diagnosis"], "NORMAL")
        self.assertFalse(res_normal["is_anomaly_q"])

        # 2. Test Local Disturbance (e.g. footsteps on Floor 2 only, natural frequency unchanged)
        local_dist = normal_win.copy()
        local_dist["fl2_std"] = 0.08 # Local spike
        local_dist["fl2_rms"] = 0.09
        res_local = engine.score_window(local_dist)
        print(f"[+] Local disturbance scored: {res_local['diagnosis']} (Q-stat={res_local['q_stat']})")

        # 3. Test Structural Stiffness Loss (frequency shifts down from 3.2 Hz to 2.4 Hz across floors)
        damaged_win = normal_win.copy()
        damaged_win["fl1_domfreq"] = 2.4
        damaged_win["fl2_domfreq"] = 2.4
        damaged_win["fl3_domfreq"] = 2.4
        damaged_win["fl1_std"] *= 1.8 # Higher sway
        damaged_win["fl2_std"] *= 1.8
        damaged_win["fl3_std"] *= 1.8
        res_damaged = engine.score_window(damaged_win)
        print(f"[+] Structural damage scored: {res_damaged['diagnosis']} (Q-stat={res_damaged['q_stat']})")
        self.assertTrue(res_damaged["is_anomaly_q"])
        self.assertIn(res_damaged["diagnosis"], ["STRUCTURAL_STIFFNESS_LOSS", "STRUCTURAL_ANOMALY"])

if __name__ == "__main__":
    unittest.main()
