#pragma once
#include <stdint.h>
#include <stdbool.h>
#include <string.h>
#include <math.h>
#include "SensorInterface.h"

/**
 * @file SimulatedSensor.h
 * @brief Pure C++ software sensor feeder for PC native unit tests and hardware-in-the-loop emulation.
 */

class SimulatedSensor : public SensorInterface {
private:
    float noiseDensity;
    bool connected;
    bool configured;
    uint32_t sampleCounter;
    float simulatedFreq;
    float amplitudeG;

public:
    SimulatedSensor(float noise = 20.0f, float freq = 5.0f, float amp = 0.05f)
        : noiseDensity(noise), connected(true), configured(false),
          sampleCounter(0), simulatedFreq(freq), amplitudeG(amp) {}

    bool begin() override {
        connected = true;
        return true;
    }

    bool configure() override {
        configured = true;
        return true;
    }

    bool testConnection() override {
        return connected;
    }

    void setConnected(bool conn) {
        connected = conn;
    }

    bool readRaw(SensorDataRaw &data) override {
        if (!connected || !configured) return false;
        
        // At 100 Hz, t = sampleCounter / 100.0
        float t = (float)sampleCounter / 100.0f;
        sampleCounter++;

        float sine_val = sinf(2.0f * 3.14159265f * simulatedFreq * t);
        float az_total_g = 1.0f + amplitudeG * sine_val; // 1g gravity bias + vibration

        // Represent in 16-bit counts (16384 counts/g)
        data.ax = 0;
        data.ay = 0;
        data.az = (int32_t)(az_total_g * 16384.0f);
        data.gx = (int32_t)(amplitudeG * cosf(2.0f * 3.14159265f * simulatedFreq * t) * 131.0f);
        data.gy = 0;
        data.gz = 0;
        return true;
    }

    bool readScaled(SensorDataScaled &data) override {
        SensorDataRaw raw;
        if (!readRaw(raw)) return false;

        data.ax_g = (float)raw.ax / 16384.0f;
        data.ay_g = (float)raw.ay / 16384.0f;
        data.az_g = (float)raw.az / 16384.0f;
        data.gx_dps = (float)raw.gx / 131.0f;
        data.gy_dps = 0.0f;
        data.gz_dps = 0.0f;
        return true;
    }

    float readTemperature() override {
        return 24.5f;
    }

    SensorType getType() const override {
        return SENSOR_TYPE_SIMULATED;
    }

    const char* getName() const override {
        return "Simulated Sensor Feeder";
    }

    float getNoiseDensityUG() const override {
        return noiseDensity;
    }

    bool hasGyroscope() const override {
        return true;
    }
};

