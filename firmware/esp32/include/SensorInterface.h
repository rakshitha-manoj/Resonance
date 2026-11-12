#pragma once
#include <stdint.h>
#include <stdbool.h>

/**
 * @file SensorInterface.h
 * @brief Unified Hardware Abstraction Layer (HAL) for Structural Health Monitoring Vibration Sensors.
 *
 * Supports both baseline consumer IMUs (MPU6050) and high-precision seismic-grade MEMS (ADXL355).
 * Designed for deterministic 100 Hz sampling and high-resolution feature extraction.
 */

struct SensorDataRaw {
    int32_t ax;  ///< Raw X-axis acceleration (counts)
    int32_t ay;  ///< Raw Y-axis acceleration (counts)
    int32_t az;  ///< Raw Z-axis acceleration (counts)
    int32_t gx;  ///< Raw X-axis angular velocity (counts, 0 if accelerometer-only)
    int32_t gy;  ///< Raw Y-axis angular velocity (counts, 0 if accelerometer-only)
    int32_t gz;  ///< Raw Z-axis angular velocity (counts, 0 if accelerometer-only)
};

struct SensorDataScaled {
    float ax_g;     ///< Acceleration X in g (1g = 9.80665 m/s^2)
    float ay_g;     ///< Acceleration Y in g
    float az_g;     ///< Acceleration Z in g
    float gx_dps;   ///< Angular velocity X in degrees/sec (0.0 if not available)
    float gy_dps;   ///< Angular velocity Y in degrees/sec (0.0 if not available)
    float gz_dps;   ///< Angular velocity Z in degrees/sec (0.0 if not available)
};

enum SensorType {
    SENSOR_TYPE_UNKNOWN = 0,
    SENSOR_TYPE_MPU6050 = 1,   ///< 6-axis IMU (baseline consumer grade, 400 ug/sqrt(Hz))
    SENSOR_TYPE_ADXL355 = 2,   ///< 3-axis ultra-low-noise precision MEMS (20 ug/sqrt(Hz))
    SENSOR_TYPE_ADXL345 = 3,   ///< 3-axis low-cost MEMS (290 ug/sqrt(Hz))
    SENSOR_TYPE_SIMULATED = 4  ///< Software harness / Wokwi virtual feeder
};

class SensorInterface {
public:
    virtual ~SensorInterface() {}

    /**
     * @brief Initialize bus interface (I2C or SPI) and verify hardware identity register.
     * @return true if communication succeeded and device ID matched expected value.
     */
    virtual bool begin() = 0;

    /**
     * @brief Configure sensor ranges, internal digital filters, and sample rates.
     * @return true if read-back register verification matched configuration.
     */
    virtual bool configure() = 0;

    /**
     * @brief Verify active connection to sensor.
     */
    virtual bool testConnection() = 0;

    /**
     * @brief Read single raw 6-axis frame.
     * @param data Struct receiving raw integer counts.
     * @return true if read succeeded.
     */
    virtual bool readRaw(SensorDataRaw &data) = 0;

    /**
     * @brief Read single calibrated/scaled physical frame in engineering units (g, deg/s).
     * @param data Struct receiving scaled float values.
     * @return true if read succeeded.
     */
    virtual bool readScaled(SensorDataScaled &data) = 0;

    /**
     * @brief Read sensor internal temperature in degrees Celsius.
     */
    virtual float readTemperature() = 0;

    /**
     * @brief Sensor classification type.
     */
    virtual SensorType getType() const = 0;

    /**
     * @brief Human-readable sensor name.
     */
    virtual const char* getName() const = 0;

    /**
     * @brief Typical noise density of this sensor in ug/sqrt(Hz).
     */
    virtual float getNoiseDensityUG() const = 0;

    /**
     * @brief Check if sensor provides gyroscope / rotational channels.
     */
    virtual bool hasGyroscope() const = 0;
};

