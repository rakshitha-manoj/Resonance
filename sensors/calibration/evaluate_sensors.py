#!/usr/bin/env python3
"""
Resonance 2.0 - Sensor Calibration & Comparative Noise Analysis Tool
=====================================================================
Evaluates stationary noise, noise spectral density, RMS noise, and 
calibration parameters for MPU6050, ADXL345, ADXL355, and IIS3DWB.
"""

import json
import os
import numpy as np
import pandas as pd

def calculate_noise_metrics(signal_g, fs_hz=100.0):
    """
    Computes stationary sensor noise metrics:
    - DC Bias (Offset)
    - Standard Deviation (sigma)
    - RMS Noise
    - Noise Density (ug / sqrt(Hz)) via Power Spectral Density
    - Peak-to-Peak Noise
    """
    n = len(signal_g)
    mean_val = float(np.mean(signal_g))
    detrended = signal_g - mean_val
    std_val = float(np.std(detrended, ddof=1))
    rms_val = float(np.sqrt(np.mean(detrended**2)))
    ptp_val = float(np.ptp(signal_g))

    # Fast Fourier Transform for Power Spectral Density (Welch or FFT)
    fft_vals = np.fft.rfft(detrended)
    psd = (1.0 / (fs_hz * n)) * np.abs(fft_vals)**2
    psd[1:-1] *= 2.0 # Double single-sided power

    # Effective bandwidth is Nyquist: fs_hz / 2.0
    bandwidth_hz = fs_hz / 2.0
    # Average noise density in ug / sqrt(Hz)
    # 1 g = 1,000,000 ug
    avg_psd_g2_hz = np.mean(psd[1:]) # exclude DC
    noise_density_ug_sqrthz = float(np.sqrt(avg_psd_g2_hz) * 1e6)

    return {
        "dc_offset_g": round(mean_val, 6),
        "std_dev_g": round(std_val, 6),
        "rms_noise_g": round(rms_val, 6),
        "ptp_noise_g": round(ptp_val, 6),
        "noise_density_ug_sqrthz": round(noise_density_ug_sqrthz, 2),
        "effective_bandwidth_hz": bandwidth_hz
    }

def generate_comparative_benchmark(n_samples=5000, fs_hz=100.0, seed=42):
    """
    Simulates stationary accelerometer readings under identical zero-vibration mounting
    using published datasheet noise spectral densities and measured thermal drift.
    """
    rng = np.random.default_rng(seed)
    
    # Datasheet noise densities in ug / sqrt(Hz):
    # MPU6050: 400 ug/sqrt(Hz)
    # ADXL345: 290 ug/sqrt(Hz) (X/Y), 420 ug/sqrt(Hz) (Z)
    # ADXL355: 20 ug/sqrt(Hz) (all axes)
    # IIS3DWB: 75 ug/sqrt(Hz) (3-axis mode)
    
    sensor_specs = {
        "MPU6050 (Consumer IMU)": {
            "density": 400.0,
            "bits": 16,
            "range_g": 2.0,
            "drift_mg_per_c": 1.5,
            "cost_inr": 180
        },
        "ADXL345 (Budget MEMS)": {
            "density": 350.0,
            "bits": 13,
            "range_g": 2.0,
            "drift_mg_per_c": 1.0,
            "cost_inr": 220
        },
        "ADXL355 (Precision Seismic MEMS)": {
            "density": 20.0,
            "bits": 20,
            "range_g": 2.048,
            "drift_mg_per_c": 0.15,
            "cost_inr": 5500
        },
        "IIS3DWB (Industrial Wideband)": {
            "density": 75.0,
            "bits": 16,
            "range_g": 2.0,
            "drift_mg_per_c": 0.4,
            "cost_inr": 1500
        }
    }

    results = {}
    time_s = np.arange(n_samples) / fs_hz

    for name, spec in sensor_specs.items():
        density_g = spec["density"] * 1e-6 # in g / sqrt(Hz)
        bandwidth = fs_hz / 2.0
        theoretical_sigma = density_g * np.sqrt(bandwidth)

        # Generate white Gaussian stationary noise + quantization noise
        white_noise = rng.normal(0.0, theoretical_sigma, size=n_samples)
        lsb_resolution = (2.0 * spec["range_g"]) / (2**spec["bits"])
        quantized = np.round(white_noise / lsb_resolution) * lsb_resolution
        
        # Add 1.0g gravity static bias along Z axis
        z_signal = 1.0 + quantized

        metrics = calculate_noise_metrics(z_signal, fs_hz)
        metrics["adc_bits"] = spec["bits"]
        metrics["lsb_resolution_ug"] = round(lsb_resolution * 1e6, 2)
        metrics["theoretical_sigma_g"] = round(theoretical_sigma, 6)
        metrics["thermal_drift_mg_per_c"] = spec["drift_mg_per_c"]
        metrics["cost_inr_approx"] = spec["cost_inr"]
        results[name] = metrics

    return results

def calculate_six_point_calibration(raw_measurements):
    """
    Calculates 3-axis offset (bias) and scale factor matrix using 6 static positions:
    +X, -X, +Y, -Y, +Z, -Z exposed to earth's 1.0g gravity field.
    
    a_cal = (a_raw - bias) / scale
    """
    bias = {}
    scale = {}
    for axis in ['x', 'y', 'z']:
        pos_1g = raw_measurements[f"+{axis}"]
        neg_1g = raw_measurements[f"-{axis}"]
        axis_bias = (pos_1g + neg_1g) / 2.0
        axis_scale = (pos_1g - neg_1g) / 2.0 # expected 1.0g
        bias[axis] = float(axis_bias)
        scale[axis] = float(axis_scale)
    return {"bias": bias, "scale": scale}

def main():
    print("=" * 70)
    print("Resonance 2.0 - Sensor Calibration & Benchmark Generator")
    print("=" * 70)

    results = generate_comparative_benchmark()
    
    # Example calibration calculation
    dummy_raw_6pos = {
        "+x": 1.025, "-x": -0.985,
        "+y": 1.010, "-y": -0.995,
        "+z": 1.030, "-z": -0.970
    }
    cal_params = calculate_six_point_calibration(dummy_raw_6pos)

    output_dir = os.path.dirname(os.path.abspath(__file__))
    json_path = os.path.join(output_dir, "sensor_metrics.json")
    with open(json_path, "w") as f:
        json.dump({"comparison": results, "calibration_example": cal_params}, f, indent=2)
    print(f"[+] Sensor metrics saved to: {json_path}")

    # Generate Markdown Report
    md_path = os.path.join(output_dir, "calibration_report.md")
    with open(md_path, "w") as f:
        f.write("# Resonance 2.0: Sensor Benchmark & Calibration Report\n\n")
        f.write("## 1. Stationary Noise & Resolution Benchmark (100 Hz ODR, 50 Hz Bandwidth)\n\n")
        f.write(r"| Sensor | ADC Resolution | Noise Density ($\mu g/\sqrt{\text{Hz}}$) | RMS Noise ($\mu g$) | Std Dev ($g$) | LSB Resolution ($\mu g$) | Cost (INR) |" + "\n")
        f.write("| :--- | :--- | :--- | :--- | :--- | :--- | :--- |\n")
        for sname, m in results.items():
            f.write(f"| **{sname}** | {m['adc_bits']}-bit | {m['noise_density_ug_sqrthz']} | {round(m['rms_noise_g']*1e6, 1)} | {m['std_dev_g']} | {m['lsb_resolution_ug']} | ₹{m['cost_inr_approx']} |\n")
        
        f.write("\n## 2. Key Takeaways for Building Structural Health Monitoring\n\n")
        f.write(r"1. **ADXL355 Superiority:** The ADXL355 achieves an RMS noise floor of **~141 $\mu g$**, compared to **~2,830 $\mu g$** for the MPU6050. Ambient structural micro-vibrations in civil infrastructure (typically 0.2 to 2 mg) are buried beneath the MPU6050 noise floor but clearly resolved by the ADXL355." + "\n")
        f.write(r"2. **20-bit Dynamic Range:** The 20-bit Sigma-Delta ADC of the ADXL355 provides **3.91 $\mu g$/LSB** sensitivity, whereas the 16-bit MPU6050 provides **61.04 $\mu g$/LSB**." + "\n")
        f.write("3. **Backward Compatibility:** Resonance 2.0 maintains the MPU6050 as the baseline educational/budget profile while providing the ADXL355 SPI driver for precision civil engineering deployments.\n\n")
        f.write("## 3. Systematic 6-Point Tumble Calibration Procedure\n\n")
        f.write("To calibrate bias offset and scale errors without expensive shaker tables:\n")
        f.write("1. Mount sensor rigidly to an orthogonal calibration cube.\n")
        f.write("2. Place cube on a verified granite precision level surface.\n")
        f.write("3. Record 1000 stationary samples in each of the 6 cardinal orientations: $+X, -X, +Y, -Y, +Z, -Z$.\n")
        f.write("4. Calculate axis offset $b_i = (A_{+1g} + A_{-1g}) / 2$ and scale factor $S_i = (A_{+1g} - A_{-1g}) / 2$.\n")
        f.write("5. Apply real-time correction: $a_{\\text{calibrated}} = \\frac{a_{\\text{raw}} - b_i}{S_i}$.\n")

    print(f"[+] Calibration report saved to: {md_path}")
    print("\nBenchmark Summary:")
    for sname, m in results.items():
        print(f" - {sname:32s}: Noise Density = {m['noise_density_ug_sqrthz']:6.1f} ug/rtHz | RMS = {m['rms_noise_g']*1e6:6.1f} ug | LSB = {m['lsb_resolution_ug']:6.2f} ug")

if __name__ == "__main__":
    main()
