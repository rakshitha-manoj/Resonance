#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <math.h>

/**
 * @file time_sync.h
 * @brief High-precision Linear Regression Time Synchronisation Engine for Resonance 2.0.
 *
 * Implements an FTSP-inspired clock synchronization algorithm:
 * - Solves for crystal oscillator frequency skew (drift in ppm) and clock offset.
 * - Compensates for ESP32 thermal drift (typically 20-50 ppm).
 * - Schedules 128-sample acquisition windows on global microsecond epochs.
 */

#define SYNC_MAX_POINTS 8
#define SYNC_OUTLIER_THRESHOLD_US 2000 // Discard beacon pairs with > 2 ms residual jump

struct SyncPoint {
    int64_t local_us;
    int64_t master_us;
};

class TimeSyncEngine {
private:
    SyncPoint points[SYNC_MAX_POINTS];
    uint8_t count;
    uint8_t head;
    
    double skew;           // Clock drift rate: (f_master - f_local) / f_local
    double offset_us;      // Offset at anchor point
    int64_t local_anchor;  // T_local_0
    bool is_calibrated;
    uint32_t last_sync_ms;

    void fit_linear_regression() {
        if (count < 2) return;

        double sum_x = 0.0;
        double sum_y = 0.0;
        double sum_xx = 0.0;
        double sum_xy = 0.0;
        int n = count;

        local_anchor = points[0].local_us;

        for (int i = 0; i < n; i++) {
            double x = (double)(points[i].local_us - local_anchor);
            double y = (double)(points[i].master_us - points[i].local_us); // offset
            sum_x += x;
            sum_y += y;
            sum_xx += x * x;
            sum_xy += x * y;
        }

        double denominator = (n * sum_xx - sum_x * sum_x);
        if (fabs(denominator) > 1e-9) {
            skew = (n * sum_xy - sum_x * sum_y) / denominator;
            offset_us = (sum_y - skew * sum_x) / n;
            is_calibrated = true;
        }
    }

public:
    TimeSyncEngine() 
        : count(0), head(0), skew(0.0), offset_us(0.0), 
          local_anchor(0), is_calibrated(false), last_sync_ms(0) {}

    void reset() {
        count = 0;
        head = 0;
        skew = 0.0;
        offset_us = 0.0;
        is_calibrated = false;
    }

    bool add_sync_point(int64_t local_rx_us, int64_t master_tx_us) {
        // Outlier detection: if already calibrated, check error against existing model
        if (is_calibrated) {
            int64_t predicted_master = to_global_time_us(local_rx_us);
            int64_t residual = llabs(predicted_master - master_tx_us);
            if (residual > SYNC_OUTLIER_THRESHOLD_US) {
                return false; // Outlier due to transmission retry delay
            }
        }

        points[head].local_us = local_rx_us;
        points[head].master_us = master_tx_us;
        head = (head + 1) % SYNC_MAX_POINTS;
        if (count < SYNC_MAX_POINTS) count++;

        fit_linear_regression();
        return true;
    }

    uint64_t to_global_time_us(uint64_t local_us) const {
        if (!is_calibrated) {
            return local_us; // Fallback to raw local time
        }
        double dt = (double)((int64_t)local_us - local_anchor);
        int64_t global = (int64_t)local_us + (int64_t)(offset_us + skew * dt);
        return (uint64_t)global;
    }

    uint64_t to_local_time_us(uint64_t global_us) const {
        if (!is_calibrated || fabs(1.0 + skew) < 1e-6) {
            return global_us;
        }
        // global = local + offset + skew * (local - anchor)
        // global - offset + skew * anchor = local * (1 + skew)
        double local_calc = ((double)global_us - offset_us + skew * (double)local_anchor) / (1.0 + skew);
        return (uint64_t)local_calc;
    }

    /**
     * @brief Computes local microsecond target for next synchronized window start.
     * @param window_span_us Window interval in microseconds (e.g. 1,280,000 us)
     */
    uint64_t get_next_synchronized_window_local_us(uint64_t current_local_us, uint32_t window_span_us) const {
        if (!is_calibrated) {
            return current_local_us + window_span_us;
        }
        uint64_t current_global = to_global_time_us(current_local_us);
        uint64_t next_global_epoch = ((current_global / window_span_us) + 1) * window_span_us;
        return to_local_time_us(next_global_epoch);
    }

    double get_skew_ppm() const {
        return skew * 1e6;
    }

    double get_offset_us() const {
        return offset_us;
    }

    bool is_synced() const {
        return is_calibrated;
    }
};

