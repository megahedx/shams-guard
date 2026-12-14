#pragma once

#include "shams_types.h"
#include "tinyml_model.h"
#include <cstddef>
#include <cstdint>
#include <string>

namespace shams {

// ============================================================================
// Hardware Abstraction Layer (HAL) Interface
// Implemented by Esp32Hal (hardware/Wokwi) and NativeHal (Linux unit tests)
// ============================================================================
class IShamsHal {
public:
    virtual ~IShamsHal() = default;

    // Timing (non-blocking)
    virtual uint32_t millis() const = 0;
    virtual uint32_t micros() const = 0;

    // Sensor Inputs
    virtual uint16_t readAdcRaw(AdcChannel ch) const = 0; // 12-bit: 0..4095
    virtual bool     readDht22(float& tempC, float& humidityPct) const = 0;
    virtual bool     readEstopActive() const = 0;         // true when E-stop pressed

    // Actuator Outputs
    virtual void setLoadRelay(bool energized) = 0;
    virtual void setChargeRelay(bool energized) = 0;
    virtual void setFanPwm(uint8_t dutyPct) = 0;
    virtual void setBuzzer(bool on) = 0;

    // Network & MQTT
    virtual bool isMqttConnected() const = 0;
    virtual bool publishMqtt(const char* topic, const char* payload, uint8_t qos, bool retain) = 0;

    // Local OLED & Hardware Watchdog
    virtual void updateOled(const char* line1, const char* line2, const char* line3, const char* line4) = 0;
    virtual void feedWatchdog() = 0;
};

// ============================================================================
// Pure C++17 SHA-256 & HMAC-SHA256 (Zero External Dependencies)
// ============================================================================
namespace crypto {
    std::string sha256Hex(const uint8_t* data, size_t len);
    std::string sha256Hex(const std::string& data);
    std::string hmacSha256Hex(const std::string& key, const std::string& message);
}

// ============================================================================
// Offline Store-and-Forward Ring Buffer
// ============================================================================
template <size_t Capacity>
class TelemetryRingBuffer {
public:
    void push(const TelemetryRecord& rec) {
        buffer_[head_] = rec;
        head_ = (head_ + 1) % Capacity;
        if (count_ < Capacity) {
            ++count_;
        } else {
            tail_ = (tail_ + 1) % Capacity; // Overwrite oldest
            ++dropped_;
        }
    }

    bool pop(TelemetryRecord& out) {
        if (count_ == 0) return false;
        out = buffer_[tail_];
        tail_ = (tail_ + 1) % Capacity;
        --count_;
        return true;
    }

    size_t size() const { return count_; }
    size_t capacity() const { return Capacity; }
    size_t droppedCount() const { return dropped_; }
    bool   empty() const { return count_ == 0; }
    void   clear() { head_ = tail_ = count_ = dropped_ = 0; }

private:
    TelemetryRecord buffer_[Capacity];
    size_t head_ = 0;
    size_t tail_ = 0;
    size_t count_ = 0;
    size_t dropped_ = 0;
};

// ============================================================================
// SHAMS-Guard Zone A Core Controller (Dual-Target C++17)
// ============================================================================
struct ControllerConfig {
    // Electrical & thermal safety limits
    float overloadCurrentA   = 105.0f; // Trip load relay above 105 A
    float overheatTripC      = 75.0f;  // Critical overheat threshold
    float fanOnTempC         = 45.0f;  // Hysteresis ON threshold
    float fanOffTempC        = 38.0f;  // Hysteresis OFF threshold
    float fanMaxTempC        = 65.0f;  // 100% PWM threshold
    float lowSocCutoffPct    = 15.0f;  // Deep discharge protection

    // Scheduler periods (ms)
    uint32_t controlPeriodMs   = 100;
    uint32_t tinymlPeriodMs    = 1000;
    uint32_t telemetryPeriodMs = 1000;
    uint32_t oledPeriodMs      = 500;

    // 2-Point Calibration (defaults match ideal 12-bit ESP32 ADC)
    // Battery divider: 100k / 5.6k -> V_adc = V_batt * (5.6 / 105.6) = V_batt / 18.8571
    // At 3.3V ADC full scale (4095) -> 62.2286 V full scale
    TwoPointCal calBattV = TwoPointCal::fromReferencePoints(0.0f, 0.0f, 4095.0f, 62.2286f);
    // Hall current sensor: midpoint 2048 = 0 A, 4095 = +150 A, 0 = -150 A
    TwoPointCal calBattI = TwoPointCal::fromReferencePoints(0.0f, -150.0f, 4095.0f, 150.0f);
    // LDR irradiance: 0..4095 -> 0..1000 W/m^2
    TwoPointCal calLdr   = TwoPointCal::fromReferencePoints(0.0f, 0.0f, 4095.0f, 1000.0f);

    // NTC Steinhart-Hart Beta parameters (10k NTC + 10k series resistor)
    float ntcBeta      = 3950.0f;
    float ntcR0        = 10000.0f;
    float ntcRSeries   = 10000.0f;
    float ntcT0Kelvin  = 298.15f; // 25 C

    // Security & OTA
    std::string hmacSecret     = "shams-zA-hmac-secret-2026";
    std::string otaSigningKey  = "shams-ota-ed25519-pub-2026";
    uint32_t    firmwareVersion = 10100; // v1.1.0
};

class ShamsController {
public:
    explicit ShamsController(IShamsHal& hal, const ControllerConfig& cfg = ControllerConfig());

    // Call continuously from main loop() — completely non-blocking (ZERO delay())
    void tick();

    // Physical conversion helpers (exposed for unit testing)
    float adcToNtcCelsius(uint16_t rawAdc) const;
    float estimateSocPct(float batteryV) const;

    // Operator/Cloud command handler with anti-replay seq & HMAC check
    CmdResult handleCommand(uint32_t cmdSeq,
                            bool reqLoadRelay,
                            bool reqChargeRelay,
                            int reqFanDutyPct,
                            const std::string& providedHmac);

    // Clear latched trip after operator confirms safe condition
    bool resetTrip();

    // Set load shedding state (e.g., grid outage detected)
    void setLoadShedding(bool active);

    // Verify signed OTA update manifest before flashing
    OtaVerifyResult verifyOtaManifest(const OtaManifest& manifest,
                                      const std::string& actualBinarySha256) const;

    // Inspection getters
    FsmState             state() const { return state_; }
    const SensorReadings& sensors() const { return sensors_; }
    const ActuatorState&  actuators() const { return actuators_; }
    const TinyMlResult&   tinyml() const { return tinyml_; }
    size_t               bufferedCount() const { return ringBuffer_.size(); }
    uint32_t             txSeq() const { return txSeq_; }
    uint32_t             lastCmdSeq() const { return lastCmdSeq_; }
    bool                 fanLatchedOn() const { return fanActive_; }

private:
    void sampleSensors(uint32_t nowMs);
    void runLocalControlAndFsm();
    void runTinyMl();
    void publishOrBufferTelemetry(uint32_t nowMs);
    void flushRingBuffer();
    void refreshOled();
    std::string serializeTelemetryJson(const TelemetryRecord& rec) const;

    IShamsHal& hal_;
    ControllerConfig cfg_;

    FsmState       state_ = FsmState::NORMAL;
    SensorReadings sensors_;
    ActuatorState  actuators_;
    TinyMlResult   tinyml_;

    bool loadShedding_     = false;
    bool tripLatched_      = false;
    bool fanActive_        = false; // Hysteresis state
    int  manualFanOverride_ = -1;   // -1 = auto hysteresis, 0..100 = manual override

    uint32_t lastControlMs_   = 0;
    uint32_t lastTinyMlMs_    = 0;
    uint32_t lastTelemetryMs_ = 0;
    uint32_t lastOledMs_      = 0;
    bool     initialized_     = false;

    uint32_t txSeq_      = 0;
    uint32_t lastCmdSeq_ = 0;

    TelemetryRingBuffer<64> ringBuffer_;
};

} // namespace shams
