#!/usr/bin/env python3
"""
Resonance 2.0 - Network Protocol Verification & CRC-16 Test Suite
"""

import unittest
import struct

SHM_MAGIC_0 = 0x52
SHM_MAGIC_1 = 0x45
SHM_PROTOCOL_VERSION = 0x02

def crc16_ccitt(data: bytes) -> int:
    crc = 0xFFFF
    for b in data:
        crc ^= (b << 8)
        for _ in range(8):
            if crc & 0x8000:
                crc = ((crc << 1) ^ 0x1021) & 0xFFFF
            else:
                crc = (crc << 1) & 0xFFFF
    return crc

class TestSHMProtocol(unittest.TestCase):
    def test_crc16_standard_vector(self):
        # Known test vector: "123456789" (ASCII) -> CRC-16-CCITT (0xFFFF init) = 0x29B1
        test_bytes = b"123456789"
        self.assertEqual(crc16_ccitt(test_bytes), 0x29B1)

    def test_packet_header_serialization(self):
        # Header layout (17 bytes):
        # 2B magic, 1B version, 1B msg_type, 1B node_id, 1B floor_id, 2B seq_num, 8B timestamp_us, 1B payload_len
        header_fmt = "<2sBBBBHQB"
        magic = b"RE"
        version = SHM_PROTOCOL_VERSION
        msg_type = 4  # MSG_FEATURE_FRAME
        node_id = 1
        floor_id = 3
        seq_num = 105
        timestamp_us = 127000000
        payload_len = 38

        header_bytes = struct.pack(header_fmt, magic, version, msg_type, node_id, floor_id, seq_num, timestamp_us, payload_len)
        self.assertEqual(len(header_bytes), 17)

        # Unpack and verify
        unpacked = struct.unpack(header_fmt, header_bytes)
        self.assertEqual(unpacked[0], b"RE")
        self.assertEqual(unpacked[1], 2)
        self.assertEqual(unpacked[2], 4)
        self.assertEqual(unpacked[3], 1)
        self.assertEqual(unpacked[4], 3)
        self.assertEqual(unpacked[5], 105)
        self.assertEqual(unpacked[6], 127000000)
        self.assertEqual(unpacked[7], 38)

    def test_feature_payload_serialization_and_crc(self):
        # Feature payload layout:
        # uint32 window_id, uint8 raw_class, uint8 smoothed_state, uint16 feat_us, uint16 tree_us, 7 x float32 features
        payload_fmt = "<IBBHH7f"
        window_id = 42
        raw_class = 0
        smoothed_state = 0
        feat_us = 24048
        tree_us = 7
        features = [225.59, -1.35, 8.16, 28.72, 8.26, 58.43, 53.46]

        payload_bytes = struct.pack(payload_fmt, window_id, raw_class, smoothed_state, feat_us, tree_us, *features)
        self.assertEqual(len(payload_bytes), 38)

        # Assemble complete packet: Header + Payload
        header_fmt = "<2sBBBBHQB"
        header_bytes = struct.pack(header_fmt, b"RE", SHM_PROTOCOL_VERSION, 4, 1, 1, 1, 1000000, len(payload_bytes))
        packet_data = header_bytes + payload_bytes
        
        # Calculate CRC
        crc = crc16_ccitt(packet_data)
        wire_packet = packet_data + struct.pack("<H", crc)
        self.assertEqual(len(wire_packet), 17 + 38 + 2)  # 57 bytes

        # Verify integrity
        calc_crc = crc16_ccitt(wire_packet[:-2])
        pkt_crc = struct.unpack("<H", wire_packet[-2:])[0]
        self.assertEqual(calc_crc, pkt_crc)

        # Bit flip / corruption test
        corrupted_packet = bytearray(wire_packet)
        corrupted_packet[10] ^= 0x01  # Flip one bit in timestamp
        corrupted_crc = crc16_ccitt(corrupted_packet[:-2])
        self.assertNotEqual(corrupted_crc, pkt_crc)

    def test_maximum_packet_size_under_espnow_limit(self):
        # ESP-NOW payload limit is 250 bytes
        max_allowed_len = 250
        max_packet_len = 17 + 220 + 2  # 239 bytes
        self.assertLessEqual(max_packet_len, max_allowed_len)

if __name__ == "__main__":
    unittest.main()

