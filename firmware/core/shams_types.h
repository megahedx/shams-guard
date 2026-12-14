#pragma once

#include <cstddef>
#include <cstdint>
#include <cstring>

namespace shams {

// ============================================================================
// MQTT Topic Taxonomy (Matches CONTRACT.md Section 1)
// ============================================================================
constexpr const char* TOPIC_ZA_TELEMETRY = "shams/zA/inv01/telemetry";
constexpr const char* TOPIC_ZA_STATE     = "shams/zA/inv01/state";
constexpr const char* TOPIC_ZA_STATUS    = "shams/zA/inv01/status";
constexpr const char* TOPIC_ZA_ALARM     = "shams/zA/inv01/alarm";
constexpr const char* TOPIC_ZA_CMD       = "shams/zA/inv01/cmd";
constexpr const char* TOPIC_SYS_SECURITY = "shams/sys/security/events";

// ============================================================================
// Hardware Pinout (ESP32 DevKitC v4 — ADC1-Safe when Wi-Fi is Active)
// ============================================================================
constexpr uint8_t PIN_ADC_BATT_V     = 34; // ADC1_CH6, input-only, 100k/5.6k divider
constexpr uint8_t PIN_ADC_BATT_I     = 35; // ADC1_CH7, input-only, Hall current sensor
constexpr uint8_t PIN_ADC_NTC_TEMP   = 32; // ADC1_CH4, Inverter heatsink NTC 10k B=3950
constexpr uint8_t PIN_ADC_LDR_IRRAD  = 33; // ADC1_CH5, Ambient/PV reference LDR
constexpr uint8_t PIN_DHT22_DATA     = 4;  // Ambient temperature & humidity
constexpr uint8_t PIN_ESTOP_BTN      = 14; // INPUT_PULLUP active-low E-stop interrupt
constexpr uint8_t PIN_RELAY_LOAD     = 26; // Load contactor (NO, fail-safe open on LOW)
constexpr uint8_t PIN_RELAY_CHARGE   = 27; // PV charge relay
constexpr uint8_t PIN_FAN_PWM        = 25; // Cooling fan MOSFET PWM (25 kHz)
constexpr uint8_t PIN_BUZZER         = 13; // Local audible alarm buzzer
constexpr uint8_t PIN_I2C_SDA        = 21; // SSD1306 OLED SDA
constexpr uint8_t PIN_I2C_SCL        = 22; // SSD1306 OLED SCL

// ============================================================================
// ADC Channels (HAL Abstraction)
// ============================================================================
enum class AdcChannel : uint8_t {
    BATT_VOLTAGE = 0,
    BATT_CURRENT = 1,
    NTC_HEATSINK = 2,
    LDR_IRRADIANCE = 3
};

// ============================================================================
// Explicit Finite State Machine (FSM)
// ============================================================================
enum class FsmState : uint8_t {
    NORMAL = 0,
    LOAD_SHEDDING = 1,
    OVERHEAT = 2,
    OVERLOAD_TRIP = 3,
    SENSOR_FAULT = 4,
    OFFLINE_AUTONOMOUS = 5
};

inline const char* fsmStateToString(FsmState s) {
    switch (s) {
        case FsmState::NORMAL:             return "NORMAL";
        case FsmState::LOAD_SHEDDING:      return "LOAD_SHEDDING";
        case FsmState::OVERHEAT:           return "OVERHEAT";
        case FsmState::OVERLOAD_TRIP:      return "OVERLOAD_TRIP";
        case FsmState::SENSOR_FAULT:       return "SENSOR_FAULT";
        case FsmState::OFFLINE_AUTONOMOUS: return "OFFLINE_AUTONOMOUS";
        default:                           return "UNKNOWN";
    }
}

// ============================================================================
// TinyML Fault Classification Labels (Matches CONTRACT.md)
// ============================================================================
enum class TinyMlClass : uint8_t {
    NORMAL = 0,
    PV_SOILING = 1,
    INVERTER_OVERHEAT = 2,
    BATTERY_DEGRADATION = 3,
    OVERLOAD_SHORT = 4,
    SENSOR_FAULT = 5
};

inline const char* tinyMlClassToString(TinyMlClass c) {
    switch (c) {
        case TinyMlClass::NORMAL:              return "NORMAL";
        case TinyMlClass::PV_SOILING:          return "PV_SOILING";
        case TinyMlClass::INVERTER_OVERHEAT:   return "INVERTER_OVERHEAT";
        case TinyMlClass::BATTERY_DEGRADATION: return "BATTERY_DEGRADATION";
        case TinyMlClass::OVERLOAD_SHORT:      return "OVERLOAD_SHORT";
        case TinyMlClass::SENSOR_FAULT:        return "SENSOR_FAULT";
        default:                               return "UNKNOWN";
    }
}

// ============================================================================
// 2-Point Linear ADC Calibration
// ============================================================================
struct TwoPointCal {
    float gain = 1.0f;
    float offset = 0.0f;

    // Fit gain & offset from two reference points: (raw1 -> ref1), (raw2 -> ref2)
    static TwoPointCal fromReferencePoints(float raw1, float ref1, float raw2, float ref2) {
        TwoPointCal cal;
        float denom = (raw2 - raw1);
        if (denom > -1e-6f && denom < 1e-6f) {
            cal.gain = 1.0f;
            cal.offset = 0.0f;
            return cal;
        }
        cal.gain = (ref2 - ref1) / denom;
        cal.offset = ref1 - cal.gain * raw1;
        return cal;
    }

    float apply(float raw) const {
        return gain * raw + offset;
    }
};

// ============================================================================
// Sensor Snapshot & Telemetry Record
// ============================================================================
struct SensorReadings {
    uint32_t timestampMs = 0;
    uint16_t rawBattV = 0;
    uint16_t rawBattI = 0;
    uint16_t rawNtc   = 0;
    uint16_t rawLdr   = 0;

    float batteryV      = 51.2f;
    float batteryI      = 0.0f;
    float socPct        = 80.0f;
    float pBattKw       = 0.0f;
    float tInverterC    = 32.0f;
    float tAmbientC     = 26.0f;
    float humidityPct   = 52.0f;
    float irradianceWm2 = 0.0f;
    bool  estopActive   = false;
    bool  sensorValid   = true;
};

struct ActuatorState {
    bool    loadRelay   = true;
    bool    chargeRelay = true;
    uint8_t fanDutyPct  = 0;
    bool    buzzerOn    = false;
};

struct TinyMlResult {
    TinyMlClass label        = TinyMlClass::NORMAL;
    float       confidence   = 0.99f;
    uint32_t    latencyUs    = 0;
};

struct TelemetryRecord {
    uint32_t     seq              = 0;
    uint32_t     timestampMs      = 0;
    float        batteryV         = 0.0f;
    float        batteryI         = 0.0f;
    float        socPct           = 0.0f;
    float        pBattKw          = 0.0f;
    float        tInverterC       = 0.0f;
    float        tAmbientC        = 0.0f;
    float        humidityPct      = 0.0f;
    bool         loadRelay        = true;
    bool         chargeRelay      = true;
    uint8_t      fanDutyPct       = 0;
    FsmState     fsmState         = FsmState::NORMAL;
    TinyMlClass  tinymlClass      = TinyMlClass::NORMAL;
    float        tinymlConfidence = 0.99f;
    uint32_t     tinymlLatencyUs  = 0;
    bool         isBackfill       = false;
};

// ============================================================================
// Signed OTA Update Manifest
// ============================================================================
struct OtaManifest {
    uint32_t versionCode = 0;       // Monotonic semantic version (e.g., 10200 = v1.2.0)
    char     sha256Hex[65] = {0};   // Expected SHA-256 of firmware binary
    char     signatureHex[65] = {0};// HMAC/Ed25519 signature over "versionCode:sha256Hex"
};

enum class OtaVerifyResult : uint8_t {
    OK = 0,
    ERR_ROLLBACK_VERSION = 1,
    ERR_HASH_MISMATCH = 2,
    ERR_INVALID_SIGNATURE = 3
};

// ============================================================================
// Command Verification Result
// ============================================================================
enum class CmdResult : uint8_t {
    ACCEPTED = 0,
    REJECTED_REPLAY_SEQ = 1,
    REJECTED_BAD_HMAC = 2,
    REJECTED_SAFETY_LOCKOUT = 3
};

} // namespace shams
