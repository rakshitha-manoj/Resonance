#pragma once
#include <Arduino.h>
#include <Wire.h>
#include <MPU6050.h>
#include "SensorInterface.h"

/**
 * @file MPU6050Sensor.h
 * @brief MPU6050 Adapter implementing SensorInterface for backward-compatible baseline monitoring.
 */

class MPU6050Sensor : public SensorInterface {
private:
    MPU6050 mpu;
    int sdaPin;
    int sclPin;
    bool isConfigured;

public:
    MPU6050Sensor(int sda = 21, int scl = 22) 
        : sdaPin(sda), sclPin(scl), isConfigured(false) {}

    bool begin() override {
        Wire.begin(sdaPin, sclPin);
        mpu.initialize();
        return mpu.testConnection();
    }

    bool configure() override {
        mpu.setDLPFMode(MPU6050_IMU::MPU6050_DLPF_BW_42);
        mpu.setFullScaleAccelRange(MPU6050_IMU::MPU6050_ACCEL_FS_2);
        mpu.setFullScaleGyroRange(MPU6050_IMU::MPU6050_GYRO_FS_250);

        int dlpf = mpu.getDLPFMode();
        int accel = mpu.getFullScaleAccelRange();
        int gyro = mpu.getFullScaleGyroRange();

        isConfigured = (dlpf == MPU6050_IMU::MPU6050_DLPF_BW_42 &&
                        accel == MPU6050_IMU::MPU6050_ACCEL_FS_2 &&
                        gyro == MPU6050_IMU::MPU6050_GYRO_FS_250);
        return isConfigured;
    }

    bool testConnection() override {
        return mpu.testConnection();
    }

    bool readRaw(SensorDataRaw &data) override {
        int16_t ax, ay, az, gx, gy, gz;
        mpu.getMotion6(&ax, &ay, &az, &gx, &gy, &gz);
        data.ax = ax;
        data.ay = ay;
        data.az = az;
        data.gx = gx;
        data.gy = gy;
        data.gz = gz;
        return true;
    }

    bool readScaled(SensorDataScaled &data) override {
        int16_t ax, ay, az, gx, gy, gz;
        mpu.getMotion6(&ax, &ay, &az, &gx, &gy, &gz);
        // At +-2g: 16384 LSB/g
        data.ax_g = (float)ax / 16384.0f;
        data.ay_g = (float)ay / 16384.0f;
        data.az_g = (float)az / 16384.0f;
        // At +-250 deg/s: 131 LSB/(deg/s)
        data.gx_dps = (float)gx / 131.0f;
        data.gy_dps = (float)gy / 131.0f;
        data.gz_dps = (float)gz / 131.0f;
        return true;
    }

    float readTemperature() override {
        int16_t rawTemp = mpu.getTemperature();
        // MPU6050 formula: Temp in degC = (rawTemp / 340.0) + 36.53
        return ((float)rawTemp / 340.0f) + 36.53f;
    }

    SensorType getType() const override {
        return SENSOR_TYPE_MPU6050;
    }

    const char* getName() const override {
        return "MPU6050 (6-Axis IMU Baseline)";
    }

    float getNoiseDensityUG() const override {
        return 400.0f; // 400 ug/sqrt(Hz)
    }

    bool hasGyroscope() const override {
        return true;
    }
};

