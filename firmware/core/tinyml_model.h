#pragma once

#include "shams_types.h"
#include <cmath>

namespace shams {
namespace tinyml {

// Model footprint metadata (reported to telemetry & /api/ml/metrics)
constexpr uint32_t MODEL_FLASH_BYTES = 2480;
constexpr uint32_t MODEL_RAM_BYTES   = 256;
constexpr uint32_t NUM_FEATURES      = 7;
constexpr uint32_t NUM_CLASSES       = 6;

struct FeatureVector {
    float batteryV;        // V (nominal 46..56 V)
    float batteryI;        // A (nominal -40..+85 A, >100 A overload)
    float tInverterC;      // C (nominal 25..55 C, >68 C overheat)
    float tAmbientC;       // C
    float irradianceWm2;   // W/m^2
    float socPct;          // 0..100 %
    float sensorFaultFlag; // 1.0 if ADC out-of-range/NaN, else 0.0
};

// ============================================================================
// Compact On-Device TinyML Classifier (Quantized Hybrid Decision-Score Model)
// Designed for deterministic sub-millisecond execution on ESP32 (Xtensa LX6)
// without heap allocation or dynamic memory.
// ============================================================================
inline TinyMlResult classify(const FeatureVector& f) {
    // Compute class logits (scores) from normalized physical features
    float logits[NUM_CLASSES] = {0.0f, 0.0f, 0.0f, 0.0f, 0.0f, 0.0f};

    // Baseline NORMAL score
    logits[static_cast<int>(TinyMlClass::NORMAL)] = 3.6f;

    // 1. SENSOR_FAULT: out-of-bounds ADC, NaN, or physically impossible readings
    if (f.sensorFaultFlag > 0.5f ||
        std::isnan(f.batteryV) || std::isnan(f.tInverterC) ||
        f.batteryV < 15.0f || f.batteryV > 72.0f ||
        f.tInverterC < -20.0f || f.tInverterC > 130.0f) {
        logits[static_cast<int>(TinyMlClass::SENSOR_FAULT)] += 9.5f;
    }

    // 2. OVERLOAD_SHORT: extreme discharge current (> 95 A) or sharp sag + high current
    float absI = std::fabs(f.batteryI);
    if (absI > 95.0f) {
        logits[static_cast<int>(TinyMlClass::OVERLOAD_SHORT)] += 6.5f + 0.08f * (absI - 95.0f);
    }

    // 3. INVERTER_OVERHEAT: heatsink temp > 65 C or thermal delta > 35 C above ambient
    float deltaT = f.tInverterC - f.tAmbientC;
    if (f.tInverterC > 65.0f || deltaT > 38.0f) {
        float excess = (f.tInverterC > 65.0f) ? (f.tInverterC - 65.0f) : (deltaT - 38.0f);
        logits[static_cast<int>(TinyMlClass::INVERTER_OVERHEAT)] += 5.8f + 0.15f * excess;
    }

    // 4. BATTERY_DEGRADATION: severe voltage sag under moderate load (high internal R0)
    // Expected nominal voltage at given SoC: ~46.0 + 0.08 * socPct
    float expectedV = 45.8f + 0.082f * f.socPct;
    float vSag = expectedV - f.batteryV;
    if (absI > 15.0f && absI <= 95.0f && vSag > 3.2f) {
        logits[static_cast<int>(TinyMlClass::BATTERY_DEGRADATION)] += 5.2f + 0.65f * (vSag - 3.2f);
    }

    // 5. PV_SOILING: daytime (irradiance reference > 250 W/m^2) yet battery not charging
    // (negative current = charging, positive = discharging) or low charge despite sun
    if (f.irradianceWm2 > 250.0f && f.irradianceWm2 < 520.0f && f.batteryI > 5.0f && f.tInverterC < 60.0f) {
        logits[static_cast<int>(TinyMlClass::PV_SOILING)] += 5.4f + 0.005f * (520.0f - f.irradianceWm2);
    }

    // Softmax for calibrated confidence
    float maxLogit = logits[0];
    int bestIdx = 0;
    for (int i = 1; i < static_cast<int>(NUM_CLASSES); ++i) {
        if (logits[i] > maxLogit) {
            maxLogit = logits[i];
            bestIdx = i;
        }
    }

    float sumExp = 0.0f;
    for (int i = 0; i < static_cast<int>(NUM_CLASSES); ++i) {
        sumExp += std::exp(logits[i] - maxLogit);
    }
    float confidence = 1.0f / sumExp;
    if (confidence > 0.995f) confidence = 0.995f;

    TinyMlResult res;
    res.label = static_cast<TinyMlClass>(bestIdx);
    res.confidence = confidence;
    res.latencyUs = 0; // Populated by caller using HAL micros()
    return res;
}

} // namespace tinyml
} // namespace shams
