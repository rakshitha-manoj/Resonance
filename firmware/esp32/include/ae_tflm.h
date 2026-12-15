#pragma once
/* TensorFlow Lite Micro path for the int8 autoencoder (builds with -DAE_TFLM only).

   The deployed model is models/tinyml/ae_int8.tflite (embedded by tools/gen_tflm_model.py, same sha256 as the
   hand-written kernel in ae_model.h). With AE_TFLM the slave scores every window through the TFLM interpreter,
   and also runs the hand-written kernel on the same int8 input and counts any output that differs, so the board
   itself shows that both paths agree.

   Set-up:
     - model:        tflite::GetModel(ae_tflite_model), schema version checked
     - op resolver:  MicroMutableOpResolver<1> with FULLY_CONNECTED only (the model is 4 dense layers; ReLU is fused)
     - tensor arena: AE_TFLM_ARENA bytes, static (never on the loop stack); arena_used_bytes() is reported
     - input:        int8 [1, 20], quantised on the device with the model's own scale / zero point
     - output:       int8 [1, 20], dequantised with the model's output scale / zero point, then MSE vs the input */
#ifdef AE_TFLM
#include <Arduino.h>
#include <Chirale_TensorFlowLite.h>
#include "tensorflow/lite/micro/micro_interpreter.h"
#include "tensorflow/lite/micro/micro_mutable_op_resolver.h"
#include "tensorflow/lite/schema/schema_generated.h"
#include "ae_tflite_model.h"

#ifndef AE_TFLM_ARENA
#define AE_TFLM_ARENA (8 * 1024)
#endif

struct AeTflmStats {
    int ok;                 /* 1 once the interpreter is allocated */
    uint32_t arena_used;    /* bytes actually used in the tensor arena */
    uint32_t windows;       /* windows scored through TFLM */
    uint32_t mismatches;    /* int8 outputs that differ from the hand-written kernel */
    uint32_t invoke_us_last, invoke_us_max, invoke_us_sum;
    float in_scale, out_scale;
    int in_zp, out_zp;
};

static AeTflmStats g_ae_tflm = {};
static tflite::MicroInterpreter *g_ae_interp = nullptr;

/* returns 1 on success; prints the reason on failure */
static inline int ae_tflm_init(void) {
    static uint8_t arena[AE_TFLM_ARENA] __attribute__((aligned(16)));
    static tflite::MicroMutableOpResolver<1> resolver;
    const tflite::Model *model = tflite::GetModel(ae_tflite_model);
    if (model->version() != TFLITE_SCHEMA_VERSION) {
        Serial.printf("tflm: schema %u != %d\r\n", (unsigned)model->version(), TFLITE_SCHEMA_VERSION);
        return 0;
    }
    if (resolver.AddFullyConnected() != kTfLiteOk) {
        Serial.printf("tflm: resolver failed\r\n");
        return 0;
    }
    static tflite::MicroInterpreter interp(model, resolver, arena, AE_TFLM_ARENA);
    if (interp.AllocateTensors() != kTfLiteOk) {
        Serial.printf("tflm: AllocateTensors failed (arena %d B)\r\n", AE_TFLM_ARENA);
        return 0;
    }
    TfLiteTensor *in = interp.input(0), *out = interp.output(0);
    if (in->type != kTfLiteInt8 || out->type != kTfLiteInt8 || in->bytes != AE_N_IN || out->bytes != AE_N_IN) {
        Serial.printf("tflm: unexpected tensor types or sizes\r\n");
        return 0;
    }
    g_ae_interp = &interp;
    g_ae_tflm.ok = 1;
    g_ae_tflm.arena_used = (uint32_t)interp.arena_used_bytes();
    g_ae_tflm.in_scale = in->params.scale;
    g_ae_tflm.in_zp = in->params.zero_point;
    g_ae_tflm.out_scale = out->params.scale;
    g_ae_tflm.out_zp = out->params.zero_point;
    Serial.printf("tflm: ok model=%d B arena=%d B used=%u B ops=FULLY_CONNECTED in scale=%.8f zp=%d out scale=%.8f zp=%d\r\n",
                  AE_TFLITE_MODEL_LEN, AE_TFLM_ARENA, (unsigned)g_ae_tflm.arena_used, (double)g_ae_tflm.in_scale,
                  g_ae_tflm.in_zp, (double)g_ae_tflm.out_scale, g_ae_tflm.out_zp);
    return 1;
}

/* q: int8 input (already quantised); y: int8 output. Returns 1 on success. */
static inline int ae_tflm_run(const int8_t *q, int8_t *y) {
    if (!g_ae_interp) return 0;
    TfLiteTensor *in = g_ae_interp->input(0);
    for (int i = 0; i < AE_N_IN; i++) in->data.int8[i] = q[i];
    uint32_t t0 = micros();
    if (g_ae_interp->Invoke() != kTfLiteOk) return 0;
    uint32_t dt = micros() - t0;
    const TfLiteTensor *out = g_ae_interp->output(0);
    for (int i = 0; i < AE_N_IN; i++) y[i] = out->data.int8[i];
    g_ae_tflm.windows++;
    g_ae_tflm.invoke_us_last = dt;
    g_ae_tflm.invoke_us_sum += dt;
    if (dt > g_ae_tflm.invoke_us_max) g_ae_tflm.invoke_us_max = dt;
    return 1;
}
#endif
