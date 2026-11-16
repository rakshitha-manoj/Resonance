# Resonance 2.0: Building Analytics & Operational Modal Analysis (OMA)

## 1. Multi-Degree-of-Freedom (MDOF) Structural Dynamics
In Resonance 2.0, multi-floor building vibrations are modeled as an $N$-story lumped-mass shear frame:
$$M \ddot{x}(t) + C \dot{x}(t) + K x(t) = F_{\text{ambient}}(t)$$

where:
* **$M$ (Mass Matrix):** Diagonal matrix of lumped floor masses ($m_1, m_2, m_3 = 1000\ \text{kg}$).
* **$K$ (Stiffness Matrix):** Tridiagonal inter-story column stiffness matrix ($k_0 = 4.0 \times 10^5\ \text{N/m}$).
* **$C$ (Rayleigh Damping Matrix):** $C = \alpha M + \beta K$, calibrated for $2\%$ critical damping across lower vibration modes.
* **$F(t)$ (Ambient Excitation):** Stochastic white noise forces representing wind gusts and micro-tremors.

---

## 2. Operational Modal Analysis (Frequency Domain Decomposition)
Following the benchmark method by **Brincker, Zhang, and Andersen (2001)** (*Smart Materials and Structures*, DOI: 10.1088/0964-1726/10/3/303):

### 2.1 Cross-Spectral Density (CSD) Estimation
For $m=3$ synchronised channels (Floors 1, 2, 3), the spectral matrix $G_{yy}(f) \in \mathbb{C}^{3 \times 3}$ is computed via Welch's averaged periodogram:
$$G_{yy}(f) = \begin{bmatrix} P_{11}(f) & P_{12}(f) & P_{13}(f) \\ P_{21}(f) & P_{22}(f) & P_{23}(f) \\ P_{31}(f) & P_{32}(f) & P_{33}(f) \end{bmatrix}$$

### 2.2 Singular Value Decomposition (SVD)
At each discrete frequency line $f_k$:
$$G_{yy}(f_k) = U_k S_k U_k^H$$
* **1st Singular Value $s_1(f_k)$:** Represents the power spectral density of the dominant uncoupled single-degree-of-freedom mode. Resonant peaks in $s_1(f)$ directly identify the **natural frequencies** ($f_1, f_2, f_3$).
* **1st Singular Vector $u_{1}(f_k)$:** Evaluated at each resonant peak yields the **unscaled mode shape** $[\phi_1, \phi_2, \phi_3]^T$.

### 2.3 Modal Assurance Criterion (MAC)
Quantifies spatial correlation between healthy baseline mode shapes $\phi_A$ and monitored mode shapes $\phi_B$:
$$\text{MAC}(\phi_A, \phi_B) = \frac{|\phi_A^H \phi_B|^2}{(\phi_A^H \phi_A)(\phi_B^H \phi_B)}$$
* $\text{MAC} \approx 1.0$: Structural modes unchanged.
* $\text{MAC} < 0.85$: Spatial distortion indicating stiffness degradation or asymmetric structural damage.

---

## 3. Building-Level Anomaly Detection (Level 2 Intelligence)

```
       SYNCHRONISED NODE FEATURE VECTOR (12 Features)
       X = [fl1_std, fl1_kurt, fl1_dom, fl1_rms, fl2_..., fl3_...]
                                  │
                                  ▼
                    Normalized Feature Space (Z-score)
                                  │
                 ┌────────────────┴────────────────┐
                 ▼                                 ▼
      PCA Subspace Projection              Isolation Forest
         X_hat = P * P^T * X                 iForest Score
                 │                                 │
                 ▼                                 ▼
         Q-statistic (SPE)                 Is Outlier (< 0.0)?
      Q = ||X - X_hat||^2                          │
                 │                                 │
                 └────────────────┬────────────────┘
                                  ▼
                   DIAGNOSTIC DECISION LOGIC:
  • Q <= Threshold & iForest >= 0.0 ──────► NORMAL
  • Q <= Threshold & iForest < 0.0  ──────► LOCAL_DISTURBANCE (Footsteps/Machinery)
  • Q > Threshold & DomFreq Drop    ──────► STRUCTURAL_STIFFNESS_LOSS
```

### 3.1 Discrimination Between Local Disturbance and Structural Faults
* **Local Room Disturbance:** Heavy footsteps or local equipment on Floor 2 increase `fl2_std` and trigger an Isolation Forest flag, but the global correlation and natural frequencies remain consistent ($Q \le Q_{\text{threshold}}$). **Result: Logged as local activity, NO building evacuation alarm.**
* **Structural Stiffness Loss:** A foundation settlement or column failure shifts the building's global natural frequency across all floors simultaneously. This violates the PCA covariance structure, causing $Q \gg Q_{\text{threshold}}$. **Result: Flags high-severity `STRUCTURAL_STIFFNESS_LOSS` alert.**

