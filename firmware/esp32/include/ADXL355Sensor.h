#pragma once
#include <Arduino.h>
#include <SPI.h>
#include "SensorInterface.h"

/**
 * @file ADXL355Sensor.h
 * @brief High-precision SPI driver for Analog Devices ADXL355 3-Axis MEMS Accelerometer.
 *
 * Characteristics:
 * - 20-bit internal Sigma-Delta ADC resolution
 * - Ultra-low noise density: 20 ug/sqrt(Hz) (approx. 20x lower than MPU6050)
 * - Programmable internal digital low-pass anti-aliasing filter
 * - High-speed SPI interface (up to 10 MHz)
 * - Industrial / scientific structural health monitoring grade
 */

// ADXL355 Register Map
#define ADXL355_REG_DEVID_AD       0x00
#define ADXL355_REG_DEVID_MST      0x01
#define ADXL355_REG_PARTID         0x02
#define ADXL355_REG_REVID          0x03
#define ADXL355_REG_STATUS         0x04
#define ADXL355_REG_FIFO_ENTRIES   0x05
#define ADXL355_REG_TEMP2          0x06
#define ADXL355_REG_TEMP1          0x07
#define ADXL355_REG_XDATA3         0x08
#define ADXL355_REG_XDATA2         0x09
#define ADXL355_REG_XDATA1         0x0A
#define ADXL355_REG_YDATA3         0x0B
#define ADXL355_REG_YDATA2         0x0C
#define ADXL355_REG_YDATA1         0x0D
#define ADXL355_REG_ZDATA3         0x0E
#define ADXL355_REG_ZDATA2         0x0F
#define ADXL355_REG_ZDATA1         0x10
#define ADXL355_REG_FILTER         0x28
#define ADXL355_REG_RANGE          0x2C
#define ADXL355_REG_POWER_CTL      0x2D
#define ADXL355_REG_RESET          0x2F

// Expected Identity Values
#define ADXL355_DEVID_AD_VAL       0xAD
#define ADXL355_DEVID_MST_VAL      0x1D
#define ADXL355_PARTID_VAL         0xED

// Range Settings
#define ADXL355_RANGE_2G           0x01
#define ADXL355_RANGE_4G           0x02
#define ADXL355_RANGE_8G           0x03

// Scale factors: 256,000 LSB/g at +-2.048g range (3.90625 ug/LSB)
#define ADXL355_SCALE_2G           256000.0f
#define ADXL355_SCALE_4G           128000.0f
#define ADXL355_SCALE_8G           64000.0f

class ADXL355Sensor : public SensorInterface {
private:
    uint8_t csPin;
    uint8_t rangeSetting;
    float currentScale;
    SPIClass *spi;
    SPISettings spiSettings;

    uint8_t readRegister(uint8_t reg) {
        uint8_t addr = (reg << 1) | 0x01; // Bit 0 = 1 for READ
        spi->beginTransaction(spiSettings);
        digitalWrite(csPin, LOW);
        spi->transfer(addr);
        uint8_t val = spi->transfer(0x00);
        digitalWrite(csPin, HIGH);
        spi->endTransaction();
        return val;
    }

    void writeRegister(uint8_t reg, uint8_t val) {
        uint8_t addr = (reg << 1) | 0x00; // Bit 0 = 0 for WRITE
        spi->beginTransaction(spiSettings);
        digitalWrite(csPin, LOW);
        spi->transfer(addr);
        spi->transfer(val);
        digitalWrite(csPin, HIGH);
        spi->endTransaction();
    }

    int32_t parse20Bit(uint8_t b3, uint8_t b2, uint8_t b1) {
        int32_t raw = ((int32_t)b3 << 12) | ((int32_t)b2 << 4) | ((int32_t)b1 >> 4);
        if (raw & 0x00080000) {
            raw |= 0xFFF00000; // Sign extend 20-bit negative value
        }
        return raw;
    }

public:
    ADXL355Sensor(uint8_t cs = 5, SPIClass *spiBus = &SPI)
        : csPin(cs), rangeSetting(ADXL355_RANGE_2G), currentScale(ADXL355_SCALE_2G),
          spi(spiBus), spiSettings(4000000, MSBFIRST, SPI_MODE0) {}

    bool begin() override {
        pinMode(csPin, OUTPUT);
        digitalWrite(csPin, HIGH);
        spi->begin();
        delay(10);

        // Perform soft reset
        writeRegister(ADXL355_REG_RESET, 0x52);
        delay(20);

        return testConnection();
    }

    bool configure() override {
        // Standby mode to configure registers
        writeRegister(ADXL355_REG_POWER_CTL, 0x01);

        // Filter: Set ODR to 125 Hz with 31.25 Hz LPF corner (anti-alias filter for 100 Hz sampling)
        // Reg 0x28: HPF=none (0x00), LPF=31.25 Hz (0x05)
        writeRegister(ADXL355_REG_FILTER, 0x05);

        // Range: +-2.048g
        writeRegister(ADXL355_REG_RANGE, ADXL355_RANGE_2G);
        rangeSetting = ADXL355_RANGE_2G;
        currentScale = ADXL355_SCALE_2G;

        // Enter Measurement mode (clear Standby bit, enable temp sensor)
        writeRegister(ADXL355_REG_POWER_CTL, 0x00);
        delay(50); // Allow internal filters to settle

        // Verify configuration read-back
        uint8_t filterRead = readRegister(ADXL355_REG_FILTER);
        uint8_t rangeRead = readRegister(ADXL355_REG_RANGE) & 0x03;
        uint8_t powerRead = readRegister(ADXL355_REG_POWER_CTL) & 0x01;

        return (filterRead == 0x05 && rangeRead == 0x01 && powerRead == 0x00);
    }

    bool testConnection() override {
        uint8_t devid_ad = readRegister(ADXL355_REG_DEVID_AD);
        uint8_t devid_mst = readRegister(ADXL355_REG_DEVID_MST);
        uint8_t partid = readRegister(ADXL355_REG_PARTID);

        return (devid_ad == ADXL355_DEVID_AD_VAL &&
                devid_mst == ADXL355_DEVID_MST_VAL &&
                partid == ADXL355_PARTID_VAL);
    }

    bool readRaw(SensorDataRaw &data) override {
        uint8_t buf[9];
        uint8_t addr = (ADXL355_REG_XDATA3 << 1) | 0x01;

        spi->beginTransaction(spiSettings);
        digitalWrite(csPin, LOW);
        spi->transfer(addr);
        for (int i = 0; i < 9; i++) {
            buf[i] = spi->transfer(0x00);
        }
        digitalWrite(csPin, HIGH);
        spi->endTransaction();

        data.ax = parse20Bit(buf[0], buf[1], buf[2]);
        data.ay = parse20Bit(buf[3], buf[4], buf[5]);
        data.az = parse20Bit(buf[6], buf[7], buf[8]);
        data.gx = 0;
        data.gy = 0;
        data.gz = 0;
        return true;
    }

    bool readScaled(SensorDataScaled &data) override {
        SensorDataRaw raw;
        if (!readRaw(raw)) return false;

        data.ax_g = (float)raw.ax / currentScale;
        data.ay_g = (float)raw.ay / currentScale;
        data.az_g = (float)raw.az / currentScale;
        data.gx_dps = 0.0f;
        data.gy_dps = 0.0f;
        data.gz_dps = 0.0f;
        return true;
    }

    float readTemperature() override {
        uint8_t t2 = readRegister(ADXL355_REG_TEMP2);
        uint8_t t1 = readRegister(ADXL355_REG_TEMP1);
        uint16_t raw = ((uint16_t)(t2 & 0x0F) << 8) | t1;
        // ADXL355 Datasheet: 1852 LSB at 25 degC, slope -9.05 LSB/degC
        return 25.0f + ((float)raw - 1852.0f) / (-9.05f);
    }

    SensorType getType() const override {
        return SENSOR_TYPE_ADXL355;
    }

    const char* getName() const override {
        return "ADXL355 (Precision Seismic MEMS)";
    }

    float getNoiseDensityUG() const override {
        return 20.0f; // 20 ug/sqrt(Hz)
    }

    bool hasGyroscope() const override {
        return false;
    }
};

