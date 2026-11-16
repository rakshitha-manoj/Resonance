# Resonance 2.0: Precision Time Synchronisation Specification

## 1. The Critical Need for Time Synchronisation in SHM
In Structural Health Monitoring (SHM), physical damage diagnosis across multiple floors relies on **cross-channel phase relationships** and **mode shape vectors**:
* At a structural natural frequency $f$, a time offset error $\Delta t$ between two sensor nodes introduces a phase error $\Delta \theta$:
  $$\Delta \theta = 2\pi f \Delta t$$
* For a $10\text{ Hz}$ building mode:
  * A $10\text{ ms}$ packet arrival jitter causes a catastrophic $36^\circ$ phase error, making mode shapes and damage localization meaningless.
  * A **$37.1\ \mu\text{s}$ synchronisation alignment error** yields only **$0.134^\circ$ phase error**, preserving modal shape fidelity.

---

## 2. Mathematical Clock Model & Drift Estimation
Every ESP32 microcontroller relies on an internal quartz crystal resonator ($40\text{ MHz}$) which exhibits manufacturing frequency skew and ambient temperature drift:
$$T_{\text{local}}(t) = (1 + \alpha) t + \theta_0$$
where:
* $\alpha$: Crystal skew rate in parts-per-million (typically $\pm 10$ to $\pm 40\ \text{ppm}$).
* $\theta_0$: Initial phase offset upon boot.

### 2.1 Linear Regression Estimator (FTSP Protocol)
When Master Sync Beacons arrive every 5 seconds, the node pairs its local timestamp $T_{\text{local},i}$ with the coordinator's master timestamp $T_{\text{master},i}$.
Using a sliding window of the last $N=8$ beacon points, the node performs ordinary least squares regression on the offset $y_i = T_{\text{master},i} - T_{\text{local},i}$ relative to an anchor point $x_i = T_{\text{local},i} - T_{\text{local},0}$:
$$y = \hat{\alpha} x + \hat{\beta}$$
* Slope $\hat{\alpha}$: Estimated clock skew.
* Intercept $\hat{\beta}$: Instantaneous clock offset.

---

## 3. Synchronised Window Boundary Scheduling
Instead of starting 128-sample sampling windows at arbitrary random times, all nodes anchor their sampling to **global microsecond epochs**:
$$T_{\text{global,next}} = \left( \left\lfloor \frac{T_{\text{global,current}}}{W_{\text{span}}} \right\rfloor + 1 \right) \times W_{\text{span}}$$
where $W_{\text{span}} = 1,280,000\ \mu\text{s}$ ($1.28\text{ s}$ window for 128 samples at 100 Hz).

The target local microsecond tick is calculated via the inverse model:
$$T_{\text{local,target}} = \frac{T_{\text{global,next}} - \hat{\beta} + \hat{\alpha} T_{\text{local},0}}{1 + \hat{\alpha}}$$
This guarantees that **Node 1 (Roof), Node 2 (Mid-Floor), and Node 3 (Base) begin collecting Sample 0 of every window at the exact same physical instant.**

---

## 4. Experimental Validation Results
Tested in [`tests/test_time_synchronisation.py`](file:///E:/SPD%20Project/tests/test_time_synchronisation.py):
* **Nodes Tested:** 3 nodes with synthetic crystal drift ($+25\text{ ppm}, -18\text{ ppm}, +8\text{ ppm}$) and RF jitter ($\pm 40\ \mu\text{s}$).
* **Max Inter-Node Alignment Error:** **$37.10\ \mu\text{s}$** (Target: $< 1,000\ \mu\text{s}$).
* **Max Modal Phase Error at 10 Hz:** **$0.134^\circ$** (Target: $< 2.0^\circ$).

