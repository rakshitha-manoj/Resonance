#!/usr/bin/env python3
"""
Resonance 2.0 - Operational Modal Analysis (OMA) via Frequency Domain Decomposition (FDD)
========================================================================================
Reference: Brincker, Zhang, Andersen (2001), Smart Materials & Structures, DOI: 10.1088/0964-1726/10/3/303.

Performs output-only modal identification on multi-node synchronised acceleration streams:
1. Estimates Cross-Spectral Density (CSD) matrix G_yy(f).
2. Computes SVD at each spectral bin: G_yy(f) = U * S * U^H.
3. Identifies structural natural frequencies by peak-picking the 1st singular value.
4. Extracts spatial Mode Shapes from the 1st singular vector.
5. Computes Modal Assurance Criterion (MAC) matrix between healthy and damaged states.
"""

import numpy as np
from scipy import signal

class FrequencyDomainDecomposition:
    def __init__(self, fs_hz=100.0, nperseg=256, noverlap=128):
        self.fs_hz = fs_hz
        self.nperseg = nperseg
        self.noverlap = noverlap
        self.frequencies = None
        self.singular_values = None
        self.singular_vectors = None

    def fit(self, multi_channel_accel):
        """
        multi_channel_accel: shape (n_channels, n_samples)
        e.g. 3 channels corresponding to Floor 1, Floor 2, Floor 3.
        """
        n_channels, n_samples = multi_channel_accel.shape

        # Step 1: Compute Cross-Spectral Density (CSD) matrix G_yy(f) across all pairs
        # Initialize 3D CSD array: (n_freqs, n_channels, n_channels)
        freqs, pxx_init = signal.csd(multi_channel_accel[0], multi_channel_accel[0], 
                                     fs=self.fs_hz, nperseg=self.nperseg, noverlap=self.noverlap)
        n_freqs = len(freqs)
        self.frequencies = freqs

        G_yy = np.zeros((n_freqs, n_channels, n_channels), dtype=complex)

        for i in range(n_channels):
            for j in range(n_channels):
                _, p_ij = signal.csd(multi_channel_accel[i], multi_channel_accel[j],
                                     fs=self.fs_hz, nperseg=self.nperseg, noverlap=self.noverlap)
                G_yy[:, i, j] = p_ij

        # Step 2: SVD at each frequency line: G_yy(f_k) = U_k * S_k * U_k^H
        self.singular_values = np.zeros((n_freqs, n_channels))
        self.singular_vectors = np.zeros((n_freqs, n_channels, n_channels), dtype=complex)

        for k in range(n_freqs):
            # G_yy is Hermitian positive semi-definite
            U, S, Vh = np.linalg.svd(G_yy[k, :, :])
            self.singular_values[k, :] = S
            self.singular_vectors[k, :, :] = U

        return self.frequencies, self.singular_values

    def identify_modes(self, top_k=3, min_distance_bins=5):
        """
        Peak-picking on the 1st singular value s_1(f) to detect natural resonant frequencies.
        """
        s1 = self.singular_values[:, 0]
        # Ignore DC and very high frequencies
        search_region = s1.copy()
        search_region[:2] = 0.0 # Zero out DC

        peaks, props = signal.find_peaks(search_region, distance=min_distance_bins, prominence=np.max(search_region)*0.05)
        
        # Sort peaks by descending singular value magnitude
        sorted_indices = np.argsort(s1[peaks])[::-1][:top_k]
        identified_peaks = np.sort(peaks[sorted_indices])

        modes = []
        for p_idx in identified_peaks:
            freq = float(self.frequencies[p_idx])
            s_val = float(s1[p_idx])
            # Mode shape is the first singular vector at the peak
            shape_complex = self.singular_vectors[p_idx, :, 0]
            # Normalize mode shape so maximum amplitude is 1.0 (real-valued coordinate)
            max_idx = np.argmax(np.abs(shape_complex))
            phase_ref = np.angle(shape_complex[max_idx])
            shape_real = np.real(shape_complex * np.exp(-1j * phase_ref))
            shape_normalized = shape_real / (np.max(np.abs(shape_real)) + 1e-12)

            modes.append({
                "frequency_hz": round(freq, 3),
                "peak_magnitude": round(s_val, 6),
                "mode_shape": np.round(shape_normalized, 4).tolist()
            })

        return modes

    @staticmethod
    def compute_mac(mode_shape_a, mode_shape_b):
        """
        Computes Modal Assurance Criterion (MAC):
        MAC(phi_A, phi_B) = |phi_A^H * phi_B|^2 / ((phi_A^H * phi_A) * (phi_B^H * phi_B))
        """
        a = np.array(mode_shape_a).flatten()
        b = np.array(mode_shape_b).flatten()
        num = np.abs(np.dot(a, b))**2
        den = np.dot(a, a) * np.dot(b, b)
        return float(num / den) if den > 0 else 0.0

