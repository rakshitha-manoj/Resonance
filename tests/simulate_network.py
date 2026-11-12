#!/usr/bin/env python3
"""
Resonance 2.0 - Multi-Node ESP-NOW Network Simulation & Verification
=====================================================================
Simulates 3 ESP32 nodes transmitting to the Master Coordinator across
3 building floors with simulated RF packet drops and jitter.
"""

import time
import struct
import random

SHM_MAGIC = b"RE"
SHM_VERSION = 2

class NodeSimulator:
    def __init__(self, node_id, floor_id, location, loss_rate=0.0):
        self.node_id = node_id
        self.floor_id = floor_id
        self.location = location
        self.loss_rate = loss_rate
        self.seq_num = 0
        self.window_id = 0

    def generate_feature_packet(self, raw_class=0, smoothed_state=0):
        self.seq_num += 1
        self.window_id += 1

        # Header: 2s magic, B version, B msg_type(4), B node_id, B floor_id, H seq_num, Q timestamp_us, B payload_len(38)
        header = struct.pack("<2sBBBBHQB", SHM_MAGIC, SHM_VERSION, 4, self.node_id, self.floor_id, self.seq_num, int(time.time() * 1e6), 38)
        
        # Simulated features: az_std, az_kurt, az_domfreq, gx_std, gx_domfreq, ax_std, ay_std
        features = [225.0, -1.35, 8.0, 28.0, 8.0, 50.0, 48.0]
        payload = struct.pack("<IBBHH7f", self.window_id, raw_class, smoothed_state, 24000, 7, *features)

        # In a real channel, packet might be dropped
        if random.random() < self.loss_rate:
            return None # Dropped packet

        return header + payload

class CoordinatorSimulator:
    def __init__(self):
        self.nodes = {}

    def receive_packet(self, packet_bytes):
        if not packet_bytes or len(packet_bytes) < 17:
            return None
        
        header_fmt = "<2sBBBBHQB"
        magic, ver, msg_type, node_id, floor_id, seq_num, ts_us, payload_len = struct.unpack(header_fmt, packet_bytes[:17])
        
        if magic != SHM_MAGIC or ver != SHM_VERSION:
            return {"error": "invalid_magic"}

        if node_id not in self.nodes:
            self.nodes[node_id] = {
                "floor": floor_id,
                "rx_count": 0,
                "lost_count": 0,
                "last_seq": seq_num
            }
        else:
            expected = self.nodes[node_id]["last_seq"] + 1
            if seq_num > expected:
                self.nodes[node_id]["lost_count"] += (seq_num - expected)
            self.nodes[node_id]["last_seq"] = seq_num

        self.nodes[node_id]["rx_count"] += 1
        return {"status": "ok", "node_id": node_id, "seq": seq_num}

def run_simulation(num_windows=50):
    print("=" * 70)
    print("Resonance 2.0: 3-Node Distributed Network Simulation")
    print("=" * 70)

    nodes = [
        NodeSimulator(node_id=1, floor_id=3, location="FL3_ROOF", loss_rate=0.02), # 2% loss
        NodeSimulator(node_id=2, floor_id=2, location="FL2_MID", loss_rate=0.05),  # 5% loss
        NodeSimulator(node_id=3, floor_id=1, location="FL1_BASE", loss_rate=0.00)  # 0% loss
    ]

    coordinator = CoordinatorSimulator()

    for w in range(num_windows):
        for node in nodes:
            pkt = node.generate_feature_packet(raw_class=0, smoothed_state=0)
            if pkt:
                coordinator.receive_packet(pkt)

    print(f"\nSimulation Results over {num_windows} consecutive windows (1.28 s each):")
    for nid, stats in coordinator.nodes.items():
        total_sent = stats["rx_count"] + stats["lost_count"]
        pdr = (stats["rx_count"] / total_sent) * 100.0 if total_sent > 0 else 0.0
        print(f" - Node {nid} (Floor {stats['floor']}): Received = {stats['rx_count']:2d} | Lost = {stats['lost_count']:2d} | PDR = {pdr:5.1f}%")

    assert coordinator.nodes[1]["rx_count"] >= 45, "Node 1 received count too low"
    assert coordinator.nodes[3]["lost_count"] == 0, "Node 3 should have 0 dropped packets"
    print("\n[+] Multi-node network simulation passed verification!")

if __name__ == "__main__":
    run_simulation()

