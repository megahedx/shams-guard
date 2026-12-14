#include "shams_core.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstring>
#include <vector>

namespace shams {

// ============================================================================
// Pure C++17 SHA-256 (FIPS 180-4) & HMAC-SHA256 (RFC 2104)
// ============================================================================
namespace crypto {

namespace {

constexpr uint32_t K[64] = {
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
};

inline uint32_t rotr(uint32_t x, uint32_t n) { return (x >> n) | (x << (32 - n)); }

void sha256Raw(const uint8_t* data, size_t len, uint8_t out[32]) {
    uint32_t h[8] = {
        0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
        0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    };

    uint64_t bitLen = static_cast<uint64_t>(len) * 8ULL;
    size_t paddedLen = ((len + 9 + 63) / 64) * 64;
    std::vector<uint8_t> msg(paddedLen, 0);
    if (len > 0) std::memcpy(msg.data(), data, len);
    msg[len] = 0x80;
    for (int i = 0; i < 8; ++i) {
        msg[paddedLen - 1 - i] = static_cast<uint8_t>((bitLen >> (i * 8)) & 0xFF);
    }

    uint32_t w[64];
    for (size_t offset = 0; offset < paddedLen; offset += 64) {
        for (int i = 0; i < 16; ++i) {
            w[i] = (static_cast<uint32_t>(msg[offset + i * 4]) << 24) |
                   (static_cast<uint32_t>(msg[offset + i * 4 + 1]) << 16) |
                   (static_cast<uint32_t>(msg[offset + i * 4 + 2]) << 8) |
                   (static_cast<uint32_t>(msg[offset + i * 4 + 3]));
        }
        for (int i = 16; i < 64; ++i) {
            uint32_t s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >> 3);
            uint32_t s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >> 10);
            w[i] = w[i - 16] + s0 + w[i - 7] + s1;
        }

        uint32_t a = h[0], b = h[1], c = h[2], d = h[3];
        uint32_t e = h[4], f = h[5], g = h[6], hh = h[7];

        for (int i = 0; i < 64; ++i) {
            uint32_t S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
            uint32_t ch = (e & f) ^ ((~e) & g);
            uint32_t temp1 = hh + S1 + ch + K[i] + w[i];
            uint32_t S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
            uint32_t maj = (a & b) ^ (a & c) ^ (b & c);
            uint32_t temp2 = S0 + maj;

            hh = g; g = f; f = e; e = d + temp1;
            d = c; c = b; b = a; a = temp1 + temp2;
        }

        h[0] += a; h[1] += b; h[2] += c; h[3] += d;
        h[4] += e; h[5] += f; h[6] += g; h[7] += hh;
    }

    for (int i = 0; i < 8; ++i) {
        out[i * 4]     = static_cast<uint8_t>((h[i] >> 24) & 0xFF);
        out[i * 4 + 1] = static_cast<uint8_t>((h[i] >> 16) & 0xFF);
        out[i * 4 + 2] = static_cast<uint8_t>((h[i] >> 8) & 0xFF);
        out[i * 4 + 3] = static_cast<uint8_t>(h[i] & 0xFF);
    }
}

std::string toHex(const uint8_t* bytes, size_t len) {
    static const char* digits = "0123456789abcdef";
    std::string res;
    res.reserve(len * 2);
    for (size_t i = 0; i < len; ++i) {
        res.push_back(digits[(bytes[i] >> 4) & 0x0F]);
        res.push_back(digits[bytes[i] & 0x0F]);
    }
    return res;
}

} // namespace

std::string sha256Hex(const uint8_t* data, size_t len) {
    uint8_t digest[32];
    sha256Raw(data, len, digest);
    return toHex(digest, 32);
}

std::string sha256Hex(const std::string& data) {
    return sha256Hex(reinterpret_cast<const uint8_t*>(data.data()), data.size());
}

std::string hmacSha256Hex(const std::string& key, const std::string& message) {
    uint8_t kBlock[64] = {0};
    if (key.size() > 64) {
        sha256Raw(reinterpret_cast<const uint8_t*>(key.data()), key.size(), kBlock);
    } else {
        std::memcpy(kBlock, key.data(), key.size());
    }

    uint8_t oKeyPad[64];
    uint8_t iKeyPad[64];
    for (int i = 0; i < 64; ++i) {
        oKeyPad[i] = kBlock[i] ^ 0x5c;
        iKeyPad[i] = kBlock[i] ^ 0x36;
    }

    std::vector<uint8_t> innerData;
    innerData.reserve(64 + message.size());
    innerData.insert(innerData.end(), iKeyPad, iKeyPad + 64);
    innerData.insert(innerData.end(), message.begin(), message.end());

    uint8_t innerHash[32];
    sha256Raw(innerData.data(), innerData.size(), innerHash);

    uint8_t outerData[64 + 32];
    std::memcpy(outerData, oKeyPad, 64);
    std::memcpy(outerData + 64, innerHash, 32);

    uint8_t finalHash[32];
    sha256Raw(outerData, sizeof(outerData), finalHash);
    return toHex(finalHash, 32);
}

} // namespace crypto

// ============================================================================
// ShamsController Implementation
// ============================================================================
ShamsController::ShamsController(IShamsHal& hal, const ControllerConfig& cfg)
    : hal_(hal), cfg_(cfg) {}

float ShamsController::adcToNtcCelsius(uint16_t rawAdc) const {
    // Open or shorted NTC thermistor check
    if (rawAdc <= 15 || rawAdc >= 4080) {
        return NAN;
    }
    // Voltage divider: 3.3V -> R_series (10k) -> ADC -> NTC (10k) -> GND
    // R_ntc = R_series * raw / (4095 - raw)
    float rNtc = cfg_.ntcRSeries * static_cast<float>(rawAdc) / (4095.0f - static_cast<float>(rawAdc));
    if (rNtc <= 0.0f) return NAN;

    // Steinhart-Hart simplified Beta equation:
    // 1/T = 1/T0 + (1/B) * ln(R_ntc / R0)
    float invT = (1.0f / cfg_.ntcT0Kelvin) + (1.0f / cfg_.ntcBeta) * std::log(rNtc / cfg_.ntcR0);
    return (1.0f / invT) - 273.15f;
}

float ShamsController::estimateSocPct(float batteryV) const {
    // 48V LiFePO4 16S nominal curve approximation: 44.0V = 0%, 54.4V = 100%
    float soc = (batteryV - 44.0f) / (54.4f - 44.0f) * 100.0f;
    if (soc < 0.0f) soc = 0.0f;
    if (soc > 100.0f) soc = 100.0f;
    return soc;
}

void ShamsController::tick() {
    uint32_t now = hal_.millis();
    hal_.feedWatchdog();

    if (!initialized_) {
        initialized_ = true;
        sampleSensors(now);
        runLocalControlAndFsm();
        runTinyMl();
        lastControlMs_   = now;
        lastTinyMlMs_    = now;
        lastTelemetryMs_ = now;
        lastOledMs_      = now;
        refreshOled();
        return;
    }

    // 1. Fast local safety & control loop (non-blocking 100 ms)
    if (static_cast<uint32_t>(now - lastControlMs_) >= cfg_.controlPeriodMs) {
        lastControlMs_ = now;
        sampleSensors(now);
        runLocalControlAndFsm();
    }

    // 2. On-device TinyML inference loop (non-blocking 1000 ms)
    if (static_cast<uint32_t>(now - lastTinyMlMs_) >= cfg_.tinymlPeriodMs) {
        lastTinyMlMs_ = now;
        runTinyMl();
    }

    // 3. Telemetry publish & offline ring-buffer store-and-forward (non-blocking 1000 ms)
    if (static_cast<uint32_t>(now - lastTelemetryMs_) >= cfg_.telemetryPeriodMs) {
        lastTelemetryMs_ = now;
        publishOrBufferTelemetry(now);
    }

    // 4. Local OLED status refresh (non-blocking 500 ms)
    if (static_cast<uint32_t>(now - lastOledMs_) >= cfg_.oledPeriodMs) {
        lastOledMs_ = now;
        refreshOled();
    }
}

void ShamsController::sampleSensors(uint32_t nowMs) {
    sensors_.timestampMs = nowMs;
    sensors_.rawBattV = hal_.readAdcRaw(AdcChannel::BATT_VOLTAGE);
    sensors_.rawBattI = hal_.readAdcRaw(AdcChannel::BATT_CURRENT);
    sensors_.rawNtc   = hal_.readAdcRaw(AdcChannel::NTC_HEATSINK);
    sensors_.rawLdr   = hal_.readAdcRaw(AdcChannel::LDR_IRRADIANCE);
    sensors_.estopActive = hal_.readEstopActive();

    sensors_.batteryV      = cfg_.calBattV.apply(static_cast<float>(sensors_.rawBattV));
    sensors_.batteryI      = cfg_.calBattI.apply(static_cast<float>(sensors_.rawBattI));
    sensors_.irradianceWm2 = cfg_.calLdr.apply(static_cast<float>(sensors_.rawLdr));
    sensors_.tInverterC    = adcToNtcCelsius(sensors_.rawNtc);
    sensors_.socPct        = estimateSocPct(sensors_.batteryV);
    sensors_.pBattKw       = (sensors_.batteryV * sensors_.batteryI) / 1000.0f;

    float tAmb = sensors_.tAmbientC;
    float hum  = sensors_.humidityPct;
    if (hal_.readDht22(tAmb, hum)) {
        sensors_.tAmbientC   = tAmb;
        sensors_.humidityPct = hum;
    }

    // Sensor sanity / fault check (open/shorted NTC or impossible battery ADC rail)
    bool ntcBad  = std::isnan(sensors_.tInverterC) || sensors_.tInverterC < -20.0f || sensors_.tInverterC > 130.0f;
    bool battBad = (sensors_.rawBattV <= 5) || (sensors_.rawBattV >= 4090);
    sensors_.sensorValid = !(ntcBad || battBad);
}

void ShamsController::runLocalControlAndFsm() {
    const bool mqttUp = hal_.isMqttConnected();

    // Highest priority: E-stop or Overcurrent short-circuit -> Fail-safe Load Disconnect
    if (sensors_.estopActive || std::fabs(sensors_.batteryI) > cfg_.overloadCurrentA) {
        tripLatched_ = true;
    }

    if (tripLatched_) {
        state_ = FsmState::OVERLOAD_TRIP;
        actuators_.loadRelay   = false; // Fail-safe OPEN
        actuators_.chargeRelay = false;
        actuators_.fanDutyPct  = 100;
        actuators_.buzzerOn    = true;
    } else if (!sensors_.sensorValid) {
        state_ = FsmState::SENSOR_FAULT;
        // Safe degraded operation: keep critical load on if battery not dead, max cooling, alarm on
        actuators_.fanDutyPct  = 100;
        actuators_.buzzerOn    = true;
    } else if (sensors_.tInverterC >= cfg_.overheatTripC) {
        state_ = FsmState::OVERHEAT;
        actuators_.loadRelay   = false; // Thermal protection disconnect
        actuators_.fanDutyPct  = 100;
        actuators_.buzzerOn    = true;
        fanActive_ = true;
    } else {
        // Normal / Load-Shedding / Offline Autonomous states
        if (!mqttUp) {
            state_ = FsmState::OFFLINE_AUTONOMOUS;
        } else if (loadShedding_) {
            state_ = FsmState::LOAD_SHEDDING;
        } else {
            state_ = FsmState::NORMAL;
        }

        // Deep discharge protection
        if (sensors_.socPct < cfg_.lowSocCutoffPct) {
            actuators_.loadRelay = false;
            actuators_.buzzerOn  = true;
        } else {
            actuators_.loadRelay = true;
            actuators_.buzzerOn  = false;
        }

        // Charge relay enabled when solar irradiance present and battery not full
        actuators_.chargeRelay = (sensors_.irradianceWm2 > 80.0f && sensors_.socPct < 98.0f);

        // Local hysteresis cooling fan PWM control
        if (manualFanOverride_ >= 0) {
            actuators_.fanDutyPct = static_cast<uint8_t>(manualFanOverride_);
        } else {
            if (!fanActive_ && sensors_.tInverterC >= cfg_.fanOnTempC) {
                fanActive_ = true;
            } else if (fanActive_ && sensors_.tInverterC <= cfg_.fanOffTempC) {
                fanActive_ = false;
            }

            if (!fanActive_) {
                actuators_.fanDutyPct = 0;
            } else if (sensors_.tInverterC >= cfg_.fanMaxTempC) {
                actuators_.fanDutyPct = 100;
            } else {
                // Proportional ramp from 35% at fanOffTempC..fanOnTempC to 100% at fanMaxTempC
                float ratio = (sensors_.tInverterC - cfg_.fanOffTempC) /
                              (cfg_.fanMaxTempC - cfg_.fanOffTempC);
                if (ratio < 0.0f) ratio = 0.0f;
                if (ratio > 1.0f) ratio = 1.0f;
                actuators_.fanDutyPct = static_cast<uint8_t>(35.0f + ratio * 65.0f);
            }
        }
    }

    // Apply outputs via HAL
    hal_.setLoadRelay(actuators_.loadRelay);
    hal_.setChargeRelay(actuators_.chargeRelay);
    hal_.setFanPwm(actuators_.fanDutyPct);
    hal_.setBuzzer(actuators_.buzzerOn);
}

void ShamsController::runTinyMl() {
    tinyml::FeatureVector fv;
    fv.batteryV        = sensors_.batteryV;
    fv.batteryI        = sensors_.batteryI;
    fv.tInverterC      = sensors_.tInverterC;
    fv.tAmbientC       = sensors_.tAmbientC;
    fv.irradianceWm2   = sensors_.irradianceWm2;
    fv.socPct          = sensors_.socPct;
    fv.sensorFaultFlag = sensors_.sensorValid ? 0.0f : 1.0f;

    uint32_t t0 = hal_.micros();
    TinyMlResult res = tinyml::classify(fv);
    uint32_t t1 = hal_.micros();
    res.latencyUs = static_cast<uint32_t>(t1 - t0);
    tinyml_ = res;
}

std::string ShamsController::serializeTelemetryJson(const TelemetryRecord& rec) const {
    char body[512];
    float safeTemp = std::isnan(rec.tInverterC) ? -999.0f : rec.tInverterC;
    std::snprintf(
        body, sizeof(body),
        "{\"seq\":%u,\"ts\":%u,\"batteryV\":%.2f,\"batteryI\":%.2f,\"socPct\":%.1f,"
        "\"pBattKw\":%.2f,\"tInverterC\":%.1f,\"tAmbientC\":%.1f,\"humidityPct\":%.1f,"
        "\"loadRelay\":%s,\"chargeRelay\":%s,\"fanDutyPct\":%u,\"fsm\":\"%s\","
        "\"tinymlClass\":\"%s\",\"tinymlConfidence\":%.2f,\"tinymlLatencyUs\":%u,"
        "\"bufferedCount\":%zu,\"backfill\":%s}",
        rec.seq,
        rec.timestampMs,
        rec.batteryV,
        rec.batteryI,
        rec.socPct,
        rec.pBattKw,
        safeTemp,
        rec.tAmbientC,
        rec.humidityPct,
        rec.loadRelay ? "true" : "false",
        rec.chargeRelay ? "true" : "false",
        static_cast<unsigned>(rec.fanDutyPct),
        fsmStateToString(rec.fsmState),
        tinyMlClassToString(rec.tinymlClass),
        rec.tinymlConfidence,
        rec.tinymlLatencyUs,
        ringBuffer_.size(),
        rec.isBackfill ? "true" : "false"
    );

    std::string bodyStr(body);
    std::string hmac = crypto::hmacSha256Hex(cfg_.hmacSecret, bodyStr);

    // Append HMAC tag inside JSON object
    bodyStr.pop_back(); // remove trailing '}'
    bodyStr += ",\"hmac\":\"" + hmac + "\"}";
    return bodyStr;
}

void ShamsController::flushRingBuffer() {
    TelemetryRecord rec;
    while (hal_.isMqttConnected() && ringBuffer_.pop(rec)) {
        rec.isBackfill = true;
        std::string json = serializeTelemetryJson(rec);
        if (!hal_.publishMqtt(TOPIC_ZA_TELEMETRY, json.c_str(), 1, false)) {
            // Broker dropped mid-flush; re-queue and stop
            ringBuffer_.push(rec);
            break;
        }
    }
}

void ShamsController::publishOrBufferTelemetry(uint32_t nowMs) {
    TelemetryRecord rec;
    rec.seq              = ++txSeq_;
    rec.timestampMs      = nowMs;
    rec.batteryV         = sensors_.batteryV;
    rec.batteryI         = sensors_.batteryI;
    rec.socPct           = sensors_.socPct;
    rec.pBattKw          = sensors_.pBattKw;
    rec.tInverterC       = sensors_.tInverterC;
    rec.tAmbientC        = sensors_.tAmbientC;
    rec.humidityPct      = sensors_.humidityPct;
    rec.loadRelay        = actuators_.loadRelay;
    rec.chargeRelay      = actuators_.chargeRelay;
    rec.fanDutyPct       = actuators_.fanDutyPct;
    rec.fsmState         = state_;
    rec.tinymlClass      = tinyml_.label;
    rec.tinymlConfidence = tinyml_.confidence;
    rec.tinymlLatencyUs  = tinyml_.latencyUs;
    rec.isBackfill       = false;

    if (hal_.isMqttConnected()) {
        // First drain any offline buffered records in FIFO order
        if (!ringBuffer_.empty()) {
            flushRingBuffer();
        }
        std::string json = serializeTelemetryJson(rec);
        if (!hal_.publishMqtt(TOPIC_ZA_TELEMETRY, json.c_str(), 0, false)) {
            ringBuffer_.push(rec);
        }
    } else {
        // Store-and-forward offline ring buffer
        ringBuffer_.push(rec);
    }
}

void ShamsController::refreshOled() {
    char l1[32], l2[32], l3[32], l4[32];
    std::snprintf(l1, sizeof(l1), "SHAMS %s", fsmStateToString(state_));
    std::snprintf(l2, sizeof(l2), "V:%.1fV I:%.1fA", sensors_.batteryV, sensors_.batteryI);
    std::snprintf(l3, sizeof(l3), "T:%.1fC FAN:%u%%",
                  std::isnan(sensors_.tInverterC) ? 0.0f : sensors_.tInverterC,
                  static_cast<unsigned>(actuators_.fanDutyPct));
    std::snprintf(l4, sizeof(l4), "ML:%s B:%zu",
                  tinyMlClassToString(tinyml_.label),
                  ringBuffer_.size());
    hal_.updateOled(l1, l2, l3, l4);
}

CmdResult ShamsController::handleCommand(uint32_t cmdSeq,
                                         bool reqLoadRelay,
                                         bool reqChargeRelay,
                                         int reqFanDutyPct,
                                         const std::string& providedHmac) {
    // 1. Anti-replay monotonic sequence check
    if (cmdSeq <= lastCmdSeq_) {
        return CmdResult::REJECTED_REPLAY_SEQ;
    }

    // 2. Canonical command string + HMAC-SHA256 verification
    char canonical[128];
    std::snprintf(canonical, sizeof(canonical), "seq=%u;load=%d;chg=%d;fan=%d",
                  cmdSeq, reqLoadRelay ? 1 : 0, reqChargeRelay ? 1 : 0, reqFanDutyPct);
    std::string expectedHmac = crypto::hmacSha256Hex(cfg_.hmacSecret, canonical);
    if (expectedHmac != providedHmac) {
        return CmdResult::REJECTED_BAD_HMAC;
    }

    // 3. Safety lockout: never allow remote override to close relay during latched overload/E-stop
    if (tripLatched_ && reqLoadRelay) {
        return CmdResult::REJECTED_SAFETY_LOCKOUT;
    }

    lastCmdSeq_ = cmdSeq;
    actuators_.loadRelay   = reqLoadRelay;
    actuators_.chargeRelay = reqChargeRelay;
    if (reqFanDutyPct >= 0 && reqFanDutyPct <= 100) {
        manualFanOverride_ = reqFanDutyPct;
        actuators_.fanDutyPct = static_cast<uint8_t>(reqFanDutyPct);
    } else {
        manualFanOverride_ = -1; // Return to auto hysteresis
    }

    hal_.setLoadRelay(actuators_.loadRelay);
    hal_.setChargeRelay(actuators_.chargeRelay);
    hal_.setFanPwm(actuators_.fanDutyPct);
    return CmdResult::ACCEPTED;
}

bool ShamsController::resetTrip() {
    if (sensors_.estopActive || std::fabs(sensors_.batteryI) > cfg_.overloadCurrentA) {
        return false; // Unsafe to reset while fault persists
    }
    tripLatched_ = false;
    runLocalControlAndFsm();
    return true;
}

void ShamsController::setLoadShedding(bool active) {
    loadShedding_ = active;
}

OtaVerifyResult ShamsController::verifyOtaManifest(const OtaManifest& manifest,
                                                   const std::string& actualBinarySha256) const {
    // 1. Anti-rollback version check
    if (manifest.versionCode <= cfg_.firmwareVersion) {
        return OtaVerifyResult::ERR_ROLLBACK_VERSION;
    }

    // 2. Firmware binary SHA-256 integrity check
    if (actualBinarySha256 != std::string(manifest.sha256Hex)) {
        return OtaVerifyResult::ERR_HASH_MISMATCH;
    }

    // 3. Cryptographic signature check over "versionCode:sha256Hex"
    std::string signedPayload = std::to_string(manifest.versionCode) + ":" + std::string(manifest.sha256Hex);
    std::string expectedSig = crypto::hmacSha256Hex(cfg_.otaSigningKey, signedPayload);
    if (expectedSig != std::string(manifest.signatureHex)) {
        return OtaVerifyResult::ERR_INVALID_SIGNATURE;
    }

    return OtaVerifyResult::OK;
}

} // namespace shams
