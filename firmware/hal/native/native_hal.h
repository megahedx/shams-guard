#pragma once

#include "../../core/shams_core.h"
#include <string>
#include <vector>

namespace shams {

struct PublishedMessage {
    std::string topic;
    std::string payload;
    uint8_t     qos;
    bool        retain;
};

// ============================================================================
// Native Linux Mock HAL for Deterministic Host Unit Testing
// ============================================================================
class NativeHal : public IShamsHal {
public:
    uint32_t nowMs = 0;
    uint32_t nowUs = 0;

    uint16_t adcValues[4] = {3300, 2048, 2048, 2048}; // V, I, NTC, LDR
    float    dhtTempC     = 26.5f;
    float    dhtHumPct    = 54.0f;
    bool     dhtOk        = true;
    bool     estopActive  = false;
    bool     mqttConnected = true;
    bool     publishShouldFail = false;

    bool    loadRelayState   = true;
    bool    chargeRelayState = true;
    uint8_t fanPwmDuty       = 0;
    bool    buzzerState      = false;
    uint32_t wdtFeedCount    = 0;

    std::string oledLines[4];
    std::vector<PublishedMessage> published;

    void advanceMs(uint32_t deltaMs) {
        nowMs += deltaMs;
        nowUs += deltaMs * 1000;
    }

    void setAdcRaw(AdcChannel ch, uint16_t raw) {
        adcValues[static_cast<uint8_t>(ch)] = raw;
    }

    uint32_t millis() const override { return nowMs; }
    uint32_t micros() const override { return nowUs + 120; } // deterministic non-zero delta

    uint16_t readAdcRaw(AdcChannel ch) const override {
        return adcValues[static_cast<uint8_t>(ch)];
    }

    bool readDht22(float& tempC, float& humidityPct) const override {
        if (!dhtOk) return false;
        tempC = dhtTempC;
        humidityPct = dhtHumPct;
        return true;
    }

    bool readEstopActive() const override { return estopActive; }

    void setLoadRelay(bool energized) override { loadRelayState = energized; }
    void setChargeRelay(bool energized) override { chargeRelayState = energized; }
    void setFanPwm(uint8_t dutyPct) override { fanPwmDuty = dutyPct; }
    void setBuzzer(bool on) override { buzzerState = on; }

    bool isMqttConnected() const override { return mqttConnected; }

    bool publishMqtt(const char* topic, const char* payload, uint8_t qos, bool retain) override {
        if (!mqttConnected || publishShouldFail) return false;
        published.push_back({topic, payload, qos, retain});
        return true;
    }

    void updateOled(const char* l1, const char* l2, const char* l3, const char* l4) override {
        oledLines[0] = l1 ? l1 : "";
        oledLines[1] = l2 ? l2 : "";
        oledLines[2] = l3 ? l3 : "";
        oledLines[3] = l4 ? l4 : "";
    }

    void feedWatchdog() override { ++wdtFeedCount; }
};

} // namespace shams
