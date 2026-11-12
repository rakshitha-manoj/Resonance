# Resonance 2.0: Sensor Benchmark & Calibration Report

## 1. Stationary Noise & Resolution Benchmark (100 Hz ODR, 50 Hz Bandwidth)

| Sensor | ADC Resolution | Noise Density ($\mu g/\sqrt{\text{Hz}}$) | RMS Noise ($\mu g$) | Std Dev ($g$) | LSB Resolution ($\mu g$) | Cost (INR) |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **MPU6050 (Consumer IMU)** | 16-bit | 399.72 | 2826.0 | 0.002827 | 61.04 | ₹180 |
| **ADXL345 (Budget MEMS)** | 13-bit | 354.91 | 2510.0 | 0.00251 | 488.28 | ₹220 |
| **ADXL355 (Precision Seismic MEMS)** | 20-bit | 19.99 | 141.0 | 0.000141 | 3.91 | ₹5500 |
| **IIS3DWB (Industrial Wideband)** | 16-bit | 75.44 | 533.0 | 0.000534 | 61.04 | ₹1500 |

## 2. Key Takeaways for Building Structural Health Monitoring

1. **ADXL355 Superiority:** The ADXL355 achieves an RMS noise floor of **~141 $\mu g$**, compared to **~2,830 $\mu g$** for the MPU6050. Ambient structural micro-vibrations in civil infrastructure (typically 0.2 to 2 mg) are buried beneath the MPU6050 noise floor but clearly resolved by the ADXL355.
2. **20-bit Dynamic Range:** The 20-bit Sigma-Delta ADC of the ADXL355 provides **3.91 $\mu g$/LSB** sensitivity, whereas the 16-bit MPU6050 provides **61.04 $\mu g$/LSB**.
3. **Backward Compatibility:** Resonance 2.0 maintains the MPU6050 as the baseline educational/budget profile while providing the ADXL355 SPI driver for precision civil engineering deployments.

## 3. Systematic 6-Point Tumble Calibration Procedure

To calibrate bias offset and scale errors without expensive shaker tables:
1. Mount sensor rigidly to an orthogonal calibration cube.
2. Place cube on a verified granite precision level surface.
3. Record 1000 stationary samples in each of the 6 cardinal orientations: $+X, -X, +Y, -Y, +Z, -Z$.
4. Calculate axis offset $b_i = (A_{+1g} + A_{-1g}) / 2$ and scale factor $S_i = (A_{+1g} - A_{-1g}) / 2$.
5. Apply real-time correction: $a_{\text{calibrated}} = \frac{a_{\text{raw}} - b_i}{S_i}$.
