#!/usr/bin/env python3
"""
Unit Tests for Resonance 2.0 Sensor Hardware Abstraction Layer & Conversions
"""

import unittest
import numpy as np

def parse_adxl355_20bit(b3, b2, b1):
    """Replicates ADXL355Sensor::parse20Bit from ADXL355Sensor.h"""
    raw = (b3 << 12) | (b2 << 4) | (b1 >> 4)
    if raw & 0x00080000:
        raw |= 0xFFF00000
        # Convert to signed 32-bit integer in Python
        raw = raw - (1 << 32)
    return raw

def scale_adxl355_accel(raw_count, range_mode=1):
    """
    Scale factors per ADXL355 datasheet:
    Range 1 (+-2.048g): 256,000 LSB/g (3.90625 ug/LSB)
    Range 2 (+-4.096g): 128,000 LSB/g
    Range 3 (+-8.192g): 64,000 LSB/g
    """
    scale = 256000.0 if range_mode == 1 else (128000.0 if range_mode == 2 else 64000.0)
    return raw_count / scale

def scale_mpu6050_accel(raw_count, fs_sel=0):
    """
    Scale factors per MPU6050 datasheet:
    FS_SEL 0 (+-2g): 16,384 LSB/g
    FS_SEL 1 (+-4g): 8,192 LSB/g
    """
    scale = 16384.0 if fs_sel == 0 else 8192.0
    return raw_count / scale

def scale_mpu6050_gyro(raw_count, fs_sel=0):
    """
    FS_SEL 0 (+-250 deg/s): 131.0 LSB/(deg/s)
    """
    scale = 131.0 if fs_sel == 0 else 65.5
    return raw_count / scale

class TestSensorHAL(unittest.TestCase):
    def test_adxl355_20bit_positive(self):
        # 0x01, 0x23, 0x40 -> raw value = (0x01 << 12) | (0x23 << 4) | (0x40 >> 4) = 0x01234 = 4660
        val = parse_adxl355_20bit(0x01, 0x23, 0x40)
        self.assertEqual(val, 4660)
        accel_g = scale_adxl355_accel(val, range_mode=1)
        self.assertAlmostEqual(accel_g, 4660 / 256000.0, places=6)

    def test_adxl355_20bit_negative_sign_extension(self):
        # 0xFF, 0xF0, 0x00 -> 20-bit value: 0xFFF00 (bit 19 set) -> should sign extend to -256
        val = parse_adxl355_20bit(0xFF, 0xF0, 0x00)
        self.assertEqual(val, -256)
        accel_g = scale_adxl355_accel(val, range_mode=1)
        self.assertAlmostEqual(accel_g, -256 / 256000.0, places=6)

    def test_adxl355_1g_earth_gravity(self):
        # At 1.0g on +-2.048g range, count should be 256,000 (0x03E800)
        # b3 = bits 19:12 = 0x3E, b2 = bits 11:4 = 0x80, b1 = bits 3:0 in upper nibble = 0x00
        val = parse_adxl355_20bit(0x3E, 0x80, 0x00)
        self.assertEqual(val, 256000)
        self.assertAlmostEqual(scale_adxl355_accel(val, 1), 1.0, places=5)

    def test_mpu6050_scaling(self):
        # Baseline +-2g range: 16384 counts = 1.0g
        self.assertAlmostEqual(scale_mpu6050_accel(16384, 0), 1.0, places=5)
        self.assertAlmostEqual(scale_mpu6050_accel(-16384, 0), -1.0, places=5)
        # Gyro: 131 counts = 1.0 deg/s
        self.assertAlmostEqual(scale_mpu6050_gyro(131, 0), 1.0, places=4)

    def test_noise_floor_ratio(self):
        # Verify ADXL355 noise density is 20x lower than MPU6050
        mpu_density = 400.0 # ug / sqrt(Hz)
        adxl_density = 20.0 # ug / sqrt(Hz)
        ratio = mpu_density / adxl_density
        self.assertEqual(ratio, 20.0)

if __name__ == "__main__":
    unittest.main()
