#!/usr/bin/env python3
"""
Resonance 2.0 - Physically-Motivated Multi-Degree-of-Freedom (MDOF) Building Simulator
=====================================================================================
Simulates a 3-story shear building subjected to ambient wind excitation and ground motion.
Generates synchronised 3-floor acceleration streams under:
1. Baseline Healthy State
2. Localized Stiffness Degradation (Damage at Floor 1)
3. Sensor Malfunction / High Local Noise
"""

import os
import json
import numpy as np
import pandas as pd
from scipy import signal

def get_building_matrices(n_floors=3, m_val=1000.0, k_val=4.0e5, damage_factor=1.0):
    """
    Returns Mass (M), Stiffness (K), and Rayleigh Damping (C) matrices for an N-story shear building.
    damage_factor scales the stiffness of Floor 1 (e.g. 0.75 = 25% stiffness loss).
    """
    # Lumped floor masses (kg)
    M = np.diag([m_val] * n_floors)

    # Inter-story column stiffness (N/m)
    k = [k_val * damage_factor, k_val, k_val]

    K = np.zeros((n_floors, n_floors))
    for i in range(n_floors):
        if i == 0:
            K[0, 0] = k[0] + k[1]
            K[0, 1] = -k[1]
        elif i == n_floors - 1:
            K[i, i] = k[i]
            K[i, i - 1] = -k[i]
        else:
            K[i, i] = k[i] + k[i + 1]
            K[i, i - 1] = -k[i]
            K[i, i + 1] = -k[i + 1]

    # Modal analysis to compute theoretical natural frequencies
    eigvals, eigvecs = np.linalg.eigh(np.linalg.inv(M) @ K)
    natural_freqs_hz = np.sqrt(np.maximum(eigvals, 0)) / (2.0 * np.pi)

    # Rayleigh damping: C = alpha * M + beta * K for 2% damping at modes 1 and 2
    w1, w2 = 2.0 * np.pi * natural_freqs_hz[0], 2.0 * np.pi * natural_freqs_hz[1]
    zeta = 0.02
    coeff = 2.0 * zeta / (w1 + w2)
    alpha = coeff * w1 * w2
    beta = coeff
    C = alpha * M + beta * K

    return M, C, K, natural_freqs_hz, eigvecs

def simulate_building_dynamics(M, C, K, duration_s=64.0, fs_sim=500.0, seed=42):
    """
    Simulates dynamic vibration response using vectorized Scipy State-Space LSIM.
    """
    n_floors = M.shape[0]
    n_steps = int(duration_s * fs_sim)
    time_sim = np.linspace(0, duration_s, n_steps, endpoint=False)
    rng = np.random.default_rng(seed)

    # Ambient stochastic wind excitation acting on each floor (N)
    wind_force = rng.normal(0.0, 50.0, size=(n_steps, n_floors))
    
    # State-space formulation: x_dot = A * x + B * F
    M_inv = np.linalg.inv(M)
    A = np.zeros((2 * n_floors, 2 * n_floors))
    A[:n_floors, n_floors:] = np.eye(n_floors)
    A[n_floors:, :n_floors] = -M_inv @ K
    A[n_floors:, n_floors:] = -M_inv @ C

    B = np.zeros((2 * n_floors, n_floors))
    B[n_floors:, :] = M_inv

    # Output y is acceleration: a = -M_inv @ K @ d - M_inv @ C @ v + M_inv @ F
    C_out = np.zeros((n_floors, 2 * n_floors))
    C_out[:, :n_floors] = -M_inv @ K
    C_out[:, n_floors:] = -M_inv @ C
    D_out = M_inv

    sys = signal.StateSpace(A, B, C_out, D_out)
    _, accel_history, _ = signal.lsim(sys, U=wind_force, T=time_sim)
    accel_history = accel_history.T # (n_floors, n_steps)

    # Downsample from 500 Hz to 100 Hz (1:5 decimation) with anti-aliasing Chebyshev filter
    fs_target = 100.0
    decimation_factor = int(fs_sim // fs_target)
    accel_100hz = np.zeros((n_floors, n_steps // decimation_factor))
    for i in range(n_floors):
        accel_100hz[i, :] = signal.decimate(accel_history[i, :], decimation_factor, ftype='iir')

    # Convert acceleration to g (1g = 9.80665 m/s^2) and add sensor baseline noise
    accel_g = accel_100hz / 9.80665
    sensor_noise_density = 20e-6 # 20 ug/sqrt(Hz) for ADXL355
    noise_sigma = sensor_noise_density * np.sqrt(fs_target / 2.0)
    accel_noisy = accel_g + rng.normal(0.0, noise_sigma, size=accel_g.shape)

    return accel_noisy, fs_target

def extract_window_features(signal_window, fs=100.0):
    """Extracts 5 key structural features per axis."""
    mean_val = np.mean(signal_window)
    detrended = signal_window - mean_val
    std_val = float(np.std(detrended, ddof=1))
    
    # Excess kurtosis
    m2 = np.mean(detrended**2)
    m4 = np.mean(detrended**4)
    kurt_val = float(m4 / (m2**2) - 3.0) if m2 > 1e-12 else 0.0

    # Dominant frequency via FFT (excluding DC)
    rfft = np.fft.rfft(detrended)
    freqs = np.fft.rfftfreq(len(signal_window), 1.0 / fs)
    domfreq = float(freqs[1 + np.argmax(np.abs(rfft[1:]))])
    rms_val = float(np.sqrt(np.mean(signal_window**2)))

    return {
        "std": round(std_val, 6),
        "kurt": round(kurt_val, 6),
        "domfreq": round(domfreq, 4),
        "rms": round(rms_val, 6)
    }

def generate_multi_floor_dataset(out_csv_path):
    print("=" * 70)
    print("Resonance 2.0: Generating MDOF Multi-Floor Building Dataset")
    print("=" * 70)

    # 1. Healthy Building
    M_h, C_h, K_h, freqs_h, modes_h = get_building_matrices(n_floors=3, damage_factor=1.0)
    print(f"[+] Healthy Structural Natural Frequencies (Hz): {np.round(freqs_h, 3).tolist()}")

    # 2. Damaged Building (25% stiffness reduction at Floor 1)
    M_d, C_d, K_d, freqs_d, modes_d = get_building_matrices(n_floors=3, damage_factor=0.75)
    print(f"[+] Damaged Structural Natural Frequencies (Hz): {np.round(freqs_d, 3).tolist()}")

    records = []
    window_n = 128

    # Simulate 50 recordings of Healthy and 50 recordings of Damaged
    for run in range(100):
        is_damaged = (run >= 50)
        M, C, K = (M_d, C_d, K_d) if is_damaged else (M_h, C_h, K_h)
        label = "damaged" if is_damaged else "healthy"

        accel, fs = simulate_building_dynamics(M, C, K, duration_s=64.0, seed=1000 + run)
        n_windows = accel.shape[1] // window_n

        for w in range(n_windows):
            start = w * window_n
            end = start + window_n
            
            row = {
                "run_id": run,
                "window_id": w,
                "condition": label,
                "is_damaged": int(is_damaged)
            }

            for floor_idx in range(3):
                floor_id = floor_idx + 1
                w_signal = accel[floor_idx, start:end]
                f = extract_window_features(w_signal, fs)
                row[f"fl{floor_id}_std"] = f["std"]
                row[f"fl{floor_id}_kurt"] = f["kurt"]
                row[f"fl{floor_id}_domfreq"] = f["domfreq"]
                row[f"fl{floor_id}_rms"] = f["rms"]

            records.append(row)

    df = pd.DataFrame(records)
    os.makedirs(os.path.dirname(out_csv_path), exist_ok=True)
    df.to_csv(out_csv_path, index=False)
    print(f"[+] Multi-Floor MDOF Dataset saved to: {out_csv_path}")
    print(f"[+] Total Synchronised Windows: {len(df)} across {df['run_id'].nunique()} dynamic simulations")

    # Save theoretical modal parameters
    modal_meta = {
        "healthy_frequencies_hz": freqs_h.tolist(),
        "damaged_frequencies_hz": freqs_d.tolist(),
        "mode_shapes_healthy": modes_h.tolist(),
        "mode_shapes_damaged": modes_d.tolist()
    }
    meta_path = out_csv_path.replace(".csv", "_meta.json")
    with open(meta_path, "w") as f:
        json.dump(modal_meta, f, indent=2)
    print(f"[+] Theoretical modal metadata saved to: {meta_path}")

if __name__ == "__main__":
    out_path = os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), 
                            "data", "processed", "mdof_multi_floor_dataset.csv")
    generate_multi_floor_dataset(out_path)
