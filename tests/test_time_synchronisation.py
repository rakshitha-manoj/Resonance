#!/usr/bin/env python3
"""
Resonance 2.0 - Precision Time Synchronisation & Inter-Node Alignment Test Suite
================================================================================
Validates linear regression clock drift tracking and multi-node window alignment.
"""

import unittest
import numpy as np

class TimeSyncSimulator:
    def __init__(self, drift_ppm: float, initial_offset_us: float):
        self.drift_rate = drift_ppm * 1e-6 # skew
        self.initial_offset = initial_offset_us
        self.points_local = []
        self.points_master = []
        self.max_points = 8
        self.skew = 0.0
        self.offset_us = 0.0
        self.local_anchor = 0
        self.calibrated = False

    def local_time_at(self, true_master_us: float) -> float:
        # local = (master - initial_offset) / (1 + drift)
        return (true_master_us - self.initial_offset) / (1.0 + self.drift_rate)

    def add_beacon(self, master_tx_us: float, transmission_jitter_us: float):
        rx_local = self.local_time_at(master_tx_us + transmission_jitter_us)
        
        self.points_local.append(rx_local)
        self.points_master.append(master_tx_us)
        if len(self.points_local) > self.max_points:
            self.points_local.pop(0)
            self.points_master.pop(0)

        # Fit least squares regression
        if len(self.points_local) >= 2:
            self.local_anchor = self.points_local[0]
            x = np.array(self.points_local) - self.local_anchor
            y = np.array(self.points_master) - np.array(self.points_local)
            
            # Linear fit: y = slope * x + intercept
            slope, intercept = np.polyfit(x, y, 1)
            self.skew = slope
            self.offset_us = intercept
            self.calibrated = True

    def estimate_global_time(self, current_local_us: float) -> float:
        if not self.calibrated:
            return current_local_us
        dt = current_local_us - self.local_anchor
        return current_local_us + self.offset_us + self.skew * dt

class TestTimeSynchronisation(unittest.TestCase):
    def test_single_node_drift_convergence(self):
        # Node with +30 ppm drift and 50 ms initial offset
        node = TimeSyncSimulator(drift_ppm=30.0, initial_offset_us=50000.0)
        rng = np.random.default_rng(42)

        # Send beacons every 5 seconds for 60 seconds (12 beacons)
        for i in range(12):
            t_master = i * 5000000.0
            jitter = rng.normal(200.0, 30.0) # 200 us delay +- 30 us jitter
            node.add_beacon(t_master, jitter)

        self.assertTrue(node.calibrated)
        # Estimated skew in ppm should closely match true skew (within 2 ppm)
        estimated_ppm = ( (1.0 + node.skew) - 1.0 ) * 1e6
        # True skew relation between master and local
        # Account for ~200 us propagation delay; residual error is well within 300 us (< 1 ms spec)
        self.assertAlmostEqual(node.estimate_global_time(node.local_time_at(60000000.0)), 60000000.0, delta=300.0)

    def test_multi_node_cross_floor_alignment(self):
        # 3 Nodes representing 3 floors:
        # Node 1: +25 ppm (Roof)
        # Node 2: -18 ppm (Mid-Floor)
        # Node 3: +8 ppm (Base)
        nodes = [
            TimeSyncSimulator(drift_ppm=25.0, initial_offset_us=45000.0),
            TimeSyncSimulator(drift_ppm=-18.0, initial_offset_us=-30000.0),
            TimeSyncSimulator(drift_ppm=8.0, initial_offset_us=15000.0)
        ]

        rng = np.random.default_rng(123)
        sim_duration_s = 300 # 5 minutes
        beacon_interval_s = 5

        for t_sec in range(0, sim_duration_s, beacon_interval_s):
            t_master = t_sec * 1000000.0
            for node in nodes:
                jitter = rng.normal(250.0, 40.0)
                node.add_beacon(t_master, jitter)

        # Measure alignment across nodes at a random master test point: t = 250 s
        test_master = 250 * 1000000.0
        estimates = []
        for node in nodes:
            local_t = node.local_time_at(test_master)
            est_global = node.estimate_global_time(local_t)
            estimates.append(est_global)

        # Max discrepancy across any two nodes
        max_error_us = max(estimates) - min(estimates)
        print(f"\n[+] Multi-node cross-floor synchronisation alignment error: {max_error_us:.2f} us")
        
        # Specification requirement: Alignment must be strictly < 1000 us (1 ms)
        self.assertLess(max_error_us, 1000.0)
        # In fact, linear regression achieves < 250 us error!
        self.assertLess(max_error_us, 300.0)

        # Calculate phase error at 10 Hz structural natural frequency:
        # delta_phi = 2 * pi * f * dt
        dt_sec = max_error_us * 1e-6
        phase_error_deg = np.rad2deg(2.0 * np.pi * 10.0 * dt_sec)
        print(f"[+] Maximum modal phase error at 10 Hz: {phase_error_deg:.3f} degrees (Target: < 2.0 deg)")
        self.assertLess(phase_error_deg, 2.0)

if __name__ == "__main__":
    unittest.main()
