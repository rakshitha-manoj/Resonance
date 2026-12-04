#pragma once
// SIM_SENSOR: a slave board WITHOUT an accelerometer (envs slave1_sim / slave2_sim). The vibration is SIMULATED: each 10 ms
// tick reads the next sample of the demo trace stored in flash (include/demo_traces.h, the same data as the netsim demo)
// instead of the MPU6050. Everything after the sample buffer (features, AE, FFT, f1 tracker, radio, fusion) is the real code.
// Holding the BOOT button adds a strong shake on top of the trace. Plain C++11, no Arduino calls (host tested,
// test/test_cloud_demo).
#include <stdint.h>
#include <math.h>
#include "demo_traces.h"

namespace sim {

// 20 Hz is outside the 3..12 Hz band of the f1 tracker, so a shake must raise an EVENT and not a false DAMAGE alarm.
constexpr float SHAKE_HZ = 20.0f;
constexpr float SHAKE_AMP = 3000.0f;   // counts (about 0.18 g); the quiet trace has a std of about 150..250 counts

static inline int16_t clip16(float v) {
    if (v > 32767.0f) return 32767;
    if (v < -32768.0f) return -32768;
    return (int16_t)lrintf(v);
}

// Sample i (0..127, 100 Hz) of node 1..2 in superframe sf. The trace loops (320 windows = 7.5 min).
static inline void sample(uint8_t node, uint32_t sf, uint32_t i, bool shake, int16_t *az, int16_t *gx) {
    const int16_t *p = DEMO_TRACE[node - 1][sf % DEMO_N_WINDOWS];
    *az = p[i];
    *gx = p[128 + i];
    if (shake) *az = clip16((float)*az + SHAKE_AMP * sinf(6.2831853f * SHAKE_HZ * 0.01f * (float)i));
}

}  // namespace sim
