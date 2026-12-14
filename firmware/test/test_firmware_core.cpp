#include "../core/shams_core.h"
#include "../hal/native/native_hal.h"

#include <cmath>
#include <cstdio>
#include <iostream>
#include <string>

using namespace shams;

static int g_passed = 0;
static int g_failed = 0;

#define ASSERT_TRUE(cond, msg) do { \
    if (cond) { \
        ++g_passed; \
    } else { \
        ++g_failed; \
        std::cerr << "[FAIL] " << __func__ << ": " << (msg) << "\n"; \
    } \
} while (0)

#define ASSERT_NEAR(actual, expected, tol, msg) do { \
    float _a = (actual); float _e = (expected); \
    if (std::fabs(_a - _e) <= (tol)) { \
        ++g_passed; \
    } else { \
        ++g_failed; \
        std::cerr << "[FAIL] " << __func__ << ": " << (msg) \
                  << " (actual=" << _a << ", expected=" << _e << ")\n"; \
    } \
} while (0)

// Helper: compute ADC raw value for a desired NTC temperature (B=3950, R0=10k, Rseries=10k)
static uint16_t tempCToRawAdc(float tempC) {
    float tempK = tempC + 273.15f;
    float rNtc = 10000.0f * std::exp(3950.0f * (1.0f / tempK - 1.0f / 298.15f));
    float raw = 4095.0f * rNtc / (10000.0f + rNtc);
    return static_cast<uint16_t>(std::round(raw));
}

// Helper: compute ADC raw for desired battery voltage (0..62.2286 V)
static uint16_t battVToRawAdc(float v) {
    return static_cast<uint16_t>(std::round(v / 62.2286f * 4095.0f));
}

// Helper: compute ADC raw for desired battery current (-150..+150 A)
static uint16_t battIToRawAdc(float amps) {
    return static_cast<uint16_t>(std::round((amps + 150.0f) / 300.0f * 4095.0f));
}

// ----------------------------------------------------------------------------
// Test 1: 2-Point ADC Calibration & Steinhart-Hart NTC Equation
// ----------------------------------------------------------------------------
void test_two_point_calibration_and_ntc() {
    TwoPointCal cal = TwoPointCal::fromReferencePoints(200.0f, 12.0f, 3200.0f, 54.0f);
    ASSERT_NEAR(cal.apply(200.0f), 12.0f, 0.01f, "2-point low reference");
    ASSERT_NEAR(cal.apply(3200.0f), 54.0f, 0.01f, "2-point high reference");
    ASSERT_NEAR(cal.apply(1700.0f), 33.0f, 0.01f, "2-point midpoint linear interpolation");

    NativeHal hal;
    ShamsController ctrl(hal);

    // At 25.0 C, R_ntc = 10k == R_series -> raw ADC = 2047/2048
    ASSERT_NEAR(ctrl.adcToNtcCelsius(2048), 25.0f, 0.15f, "Steinhart-Hart at 25 C");
    ASSERT_NEAR(ctrl.adcToNtcCelsius(tempCToRawAdc(50.0f)), 50.0f, 0.25f, "Steinhart-Hart at 50 C");
    ASSERT_NEAR(ctrl.adcToNtcCelsius(tempCToRawAdc(75.0f)), 75.0f, 0.35f, "Steinhart-Hart at 75 C");
    ASSERT_TRUE(std::isnan(ctrl.adcToNtcCelsius(0)), "Shorted NTC returns NaN");
    ASSERT_TRUE(std::isnan(ctrl.adcToNtcCelsius(4095)), "Open NTC returns NaN");
}

// ----------------------------------------------------------------------------
// Test 2: Local Cooling Fan Hysteresis (ON >= 45 C, OFF <= 38 C, 100% >= 65 C)
// ----------------------------------------------------------------------------
void test_fan_hysteresis() {
    NativeHal hal;
    hal.setAdcRaw(AdcChannel::BATT_VOLTAGE, battVToRawAdc(51.2f));
    hal.setAdcRaw(AdcChannel::BATT_CURRENT, battIToRawAdc(25.0f));
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(35.0f));

    ShamsController ctrl(hal);
    ctrl.tick();
    ASSERT_TRUE(hal.fanPwmDuty == 0 && !ctrl.fanLatchedOn(), "Fan OFF at 35 C");

    // Rise to 42 C (inside deadband, below 45 C ON threshold) -> stays OFF
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(42.0f));
    hal.advanceMs(150);
    ctrl.tick();
    ASSERT_TRUE(hal.fanPwmDuty == 0 && !ctrl.fanLatchedOn(), "Fan stays OFF at 42 C (hysteresis)");

    // Rise to 46 C (>= 45 C) -> turns ON
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(46.0f));
    hal.advanceMs(150);
    ctrl.tick();
    ASSERT_TRUE(ctrl.fanLatchedOn() && hal.fanPwmDuty >= 40 && hal.fanPwmDuty < 100,
                "Fan turns ON and ramps proportionally at 46 C");

    // Drop to 41 C (still above 38 C OFF threshold) -> stays ON
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(41.0f));
    hal.advanceMs(150);
    ctrl.tick();
    ASSERT_TRUE(ctrl.fanLatchedOn() && hal.fanPwmDuty > 0, "Fan stays ON at 41 C (hysteresis)");

    // Rise to 66 C -> 100% PWM
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(66.0f));
    hal.advanceMs(150);
    ctrl.tick();
    ASSERT_TRUE(hal.fanPwmDuty == 100, "Fan reaches 100% PWM at 66 C");

    // Cool down to 37 C (<= 38 C) -> turns OFF
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(37.0f));
    hal.advanceMs(150);
    ctrl.tick();
    ASSERT_TRUE(!ctrl.fanLatchedOn() && hal.fanPwmDuty == 0, "Fan turns OFF at 37 C");
}

// ----------------------------------------------------------------------------
// Test 3: Fail-Safe Overload Trip & E-Stop Latched Protection
// ----------------------------------------------------------------------------
void test_failsafe_overload_and_estop() {
    NativeHal hal;
    hal.setAdcRaw(AdcChannel::BATT_VOLTAGE, battVToRawAdc(50.0f));
    hal.setAdcRaw(AdcChannel::BATT_CURRENT, battIToRawAdc(40.0f));
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(38.0f));

    ShamsController ctrl(hal);
    ctrl.tick();
    ASSERT_TRUE(ctrl.state() == FsmState::NORMAL && hal.loadRelayState == true,
                "Normal state has load relay closed");

    // Inject 120 A overload short-circuit (> 105 A limit)
    hal.setAdcRaw(AdcChannel::BATT_CURRENT, battIToRawAdc(120.0f));
    hal.advanceMs(100);
    ctrl.tick();
    ASSERT_TRUE(ctrl.state() == FsmState::OVERLOAD_TRIP, "FSM enters OVERLOAD_TRIP on 120 A");
    ASSERT_TRUE(hal.loadRelayState == false, "Load relay immediately opens (fail-safe)");
    ASSERT_TRUE(hal.buzzerState == true, "Buzzer sounds on overload trip");

    // Current drops back to 10 A, but trip must remain LATCHED until explicit reset
    hal.setAdcRaw(AdcChannel::BATT_CURRENT, battIToRawAdc(10.0f));
    hal.advanceMs(100);
    ctrl.tick();
    ASSERT_TRUE(ctrl.state() == FsmState::OVERLOAD_TRIP && hal.loadRelayState == false,
                "Overload trip remains latched after transient clears");

    // Operator cannot force relay closed via remote command while trip is latched
    std::string canonical = "seq=1;load=1;chg=1;fan=-1";
    std::string validHmac = crypto::hmacSha256Hex("shams-zA-hmac-secret-2026", canonical);
    CmdResult lockout = ctrl.handleCommand(1, true, true, -1, validHmac);
    ASSERT_TRUE(lockout == CmdResult::REJECTED_SAFETY_LOCKOUT,
                "Remote command blocked by safety lockout while tripped");

    // Explicit safe reset restores NORMAL
    ASSERT_TRUE(ctrl.resetTrip() == true, "resetTrip succeeds when fault cleared");
    ASSERT_TRUE(ctrl.state() == FsmState::NORMAL && hal.loadRelayState == true,
                "Relay re-closes after safe reset");

    // Hardware E-stop immediately trips
    hal.estopActive = true;
    hal.advanceMs(100);
    ctrl.tick();
    ASSERT_TRUE(ctrl.state() == FsmState::OVERLOAD_TRIP && hal.loadRelayState == false,
                "E-stop forces fail-safe load relay open");
    ASSERT_TRUE(ctrl.resetTrip() == false, "Cannot reset trip while E-stop is still pressed");
}

// ----------------------------------------------------------------------------
// Test 4: Offline Autonomous Mode & Ring-Buffer Store-and-Forward Flush
// ----------------------------------------------------------------------------
void test_offline_ring_buffer_and_flush() {
    NativeHal hal;
    hal.setAdcRaw(AdcChannel::BATT_VOLTAGE, battVToRawAdc(50.5f));
    hal.setAdcRaw(AdcChannel::BATT_CURRENT, battIToRawAdc(35.0f));
    hal.setAdcRaw(AdcChannel::NTC_HEATSINK, tempCToRawAdc(40.0f));
    hal.mqttConnected = false; // Simulate broker outage

    ShamsController ctrl(hal);
    ctrl.tick();
    ASSERT_TRUE(ctrl.state() == FsmState::OFFLINE_AUTONOMOUS,
                "FSM enters OFFLINE_AUTONOMOUS when MQTT broker is down");
    ASSERT_TRUE(hal.loadRelayState == true,
                "Local load remains powered autonomously during broker outage");

    // Advance 5 seconds -> 5 telemetry packets buffered in ring buffer
    for (int i = 0; i < 5; ++i) {
        hal.advanceMs(1000);
        ctrl.tick();
    }
    ASSERT_TRUE(ctrl.bufferedCount() == 5, "5 readings stored in offline ring buffer");
    ASSERT_TRUE(hal.published.empty(), "Zero packets published while broker offline");

    // Reconnect broker and advance 1 second -> all 5 buffered records flushed + 1 live packet
    hal.mqttConnected = true;
    hal.advanceMs(1000);
    ctrl.tick();
    ASSERT_TRUE(ctrl.bufferedCount() == 0, "Ring buffer drained to 0 on reconnect");
    ASSERT_TRUE(hal.published.size() == 6, "5 backfilled + 1 live telemetry frames published");
    ASSERT_TRUE(hal.published[0].payload.find("\"backfill\":true") != std::string::npos,
                "Backfilled packets tagged with backfill:true");
    ASSERT_TRUE(hal.published[5].payload.find("\"backfill\":false") != std::string::npos,
                "Live packet tagged with backfill:false");
    ASSERT_TRUE(ctrl.state() == FsmState::NORMAL, "FSM returns to NORMAL on broker reconnect");
}

// ----------------------------------------------------------------------------
// Test 5: On-Device TinyML 6-Class Inference
// ----------------------------------------------------------------------------
void test_tinyml_inference() {
    // 1. NORMAL
    tinyml::FeatureVector fNorm{51.2f, 22.0f, 38.0f, 26.0f, 720.0f, 78.0f, 0.0f};
    auto rNorm = tinyml::classify(fNorm);
    ASSERT_TRUE(rNorm.label == TinyMlClass::NORMAL && rNorm.confidence > 0.75f, "TinyML NORMAL");

    // 2. PV_SOILING (daytime reference irradiance reduced + battery discharging)
    tinyml::FeatureVector fSoil{49.5f, 18.0f, 41.0f, 31.0f, 350.0f, 65.0f, 0.0f};
    auto rSoil = tinyml::classify(fSoil);
    ASSERT_TRUE(rSoil.label == TinyMlClass::PV_SOILING, "TinyML PV_SOILING");

    // 3. INVERTER_OVERHEAT
    tinyml::FeatureVector fHeat{50.0f, 55.0f, 74.0f, 28.0f, 600.0f, 70.0f, 0.0f};
    auto rHeat = tinyml::classify(fHeat);
    ASSERT_TRUE(rHeat.label == TinyMlClass::INVERTER_OVERHEAT, "TinyML INVERTER_OVERHEAT");

    // 4. BATTERY_DEGRADATION (severe voltage sag under moderate load)
    tinyml::FeatureVector fBatt{45.0f, 45.0f, 42.0f, 26.0f, 0.0f, 75.0f, 0.0f};
    auto rBatt = tinyml::classify(fBatt);
    ASSERT_TRUE(rBatt.label == TinyMlClass::BATTERY_DEGRADATION, "TinyML BATTERY_DEGRADATION");

    // 5. OVERLOAD_SHORT
    tinyml::FeatureVector fOver{47.5f, 118.0f, 52.0f, 26.0f, 0.0f, 60.0f, 0.0f};
    auto rOver = tinyml::classify(fOver);
    ASSERT_TRUE(rOver.label == TinyMlClass::OVERLOAD_SHORT, "TinyML OVERLOAD_SHORT");

    // 6. SENSOR_FAULT
    tinyml::FeatureVector fFault{50.0f, 20.0f, NAN, 26.0f, 500.0f, 70.0f, 1.0f};
    auto rFault = tinyml::classify(fFault);
    ASSERT_TRUE(rFault.label == TinyMlClass::SENSOR_FAULT, "TinyML SENSOR_FAULT");
}

// ----------------------------------------------------------------------------
// Test 6: HMAC-SHA256 Packet Framing & Anti-Replay Monotonic Seq Check
// ----------------------------------------------------------------------------
void test_hmac_and_antireplay() {
    NativeHal hal;
    ShamsController ctrl(hal);
    ctrl.tick();

    // Valid command seq=10
    std::string c10 = "seq=10;load=1;chg=0;fan=75";
    std::string h10 = crypto::hmacSha256Hex("shams-zA-hmac-secret-2026", c10);
    ASSERT_TRUE(ctrl.handleCommand(10, true, false, 75, h10) == CmdResult::ACCEPTED,
                "Valid HMAC + fresh seq=10 accepted");
    ASSERT_TRUE(hal.fanPwmDuty == 75 && hal.chargeRelayState == false,
                "Actuators updated by valid command");

    // Replay attack with identical seq=10
    ASSERT_TRUE(ctrl.handleCommand(10, true, false, 75, h10) == CmdResult::REJECTED_REPLAY_SEQ,
                "Replayed seq=10 rejected");

    // Stale seq=9
    std::string c9 = "seq=9;load=0;chg=0;fan=0";
    std::string h9 = crypto::hmacSha256Hex("shams-zA-hmac-secret-2026", c9);
    ASSERT_TRUE(ctrl.handleCommand(9, false, false, 0, h9) == CmdResult::REJECTED_REPLAY_SEQ,
                "Stale seq=9 rejected");

    // Tampered HMAC on fresh seq=11
    std::string badHmac = h10;
    badHmac[0] = (badHmac[0] == 'a') ? 'b' : 'a';
    ASSERT_TRUE(ctrl.handleCommand(11, false, false, 0, badHmac) == CmdResult::REJECTED_BAD_HMAC,
                "Tampered HMAC on seq=11 rejected");
}

// ----------------------------------------------------------------------------
// Test 7: Signed OTA Manifest Version Rollback & Signature Verification
// ----------------------------------------------------------------------------
void test_signed_ota_verification() {
    NativeHal hal;
    ShamsController ctrl(hal); // current firmwareVersion = 10100 (v1.1.0)

    std::string binHash = crypto::sha256Hex("shams-guard-firmware-v1.2.0-binary-image");
    std::string sigOk   = crypto::hmacSha256Hex("shams-ota-ed25519-pub-2026", "10200:" + binHash);

    OtaManifest valid{};
    valid.versionCode = 10200;
    std::snprintf(valid.sha256Hex, sizeof(valid.sha256Hex), "%s", binHash.c_str());
    std::snprintf(valid.signatureHex, sizeof(valid.signatureHex), "%s", sigOk.c_str());

    ASSERT_TRUE(ctrl.verifyOtaManifest(valid, binHash) == OtaVerifyResult::OK,
                "Valid newer signed OTA manifest passes");

    // Rollback attempt (v1.0.0 < v1.1.0)
    OtaManifest rollback = valid;
    rollback.versionCode = 10000;
    ASSERT_TRUE(ctrl.verifyOtaManifest(rollback, binHash) == OtaVerifyResult::ERR_ROLLBACK_VERSION,
                "Rollback OTA version rejected");

    // Unsigned / forged signature
    OtaManifest forged = valid;
    forged.signatureHex[0] = (forged.signatureHex[0] == '0') ? '1' : '0';
    ASSERT_TRUE(ctrl.verifyOtaManifest(forged, binHash) == OtaVerifyResult::ERR_INVALID_SIGNATURE,
                "Forged/unsigned OTA manifest rejected");

    // Binary hash mismatch (MITM corruption)
    ASSERT_TRUE(ctrl.verifyOtaManifest(valid, "deadbeef") == OtaVerifyResult::ERR_HASH_MISMATCH,
                "Corrupted OTA binary hash rejected");
}

int main() {
    std::cout << "=== SHAMS-Guard Dual-Target Firmware Core Unit Tests ===\n";
    test_two_point_calibration_and_ntc();
    test_fan_hysteresis();
    test_failsafe_overload_and_estop();
    test_offline_ring_buffer_and_flush();
    test_tinyml_inference();
    test_hmac_and_antireplay();
    test_signed_ota_verification();

    std::cout << "Results: " << g_passed << " passed, " << g_failed << " failed.\n";
    return (g_failed == 0) ? 0 : 1;
}
