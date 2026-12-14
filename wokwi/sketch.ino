/*
 * SHAMS-Guard — Zone A Hero ESP32 Firmware (Wokwi Self-Contained Edition)
 * Course: AI 411 — Principles and Design of IoT Systems (Delta University)
 *
 * Pinout (ADC1-Safe while Wi-Fi is active):
 *   GPIO34 : 48V Battery Voltage Divider (100k / 5.6k)
 *   GPIO35 : Hall Current Sensor (-150 A .. +150 A)
 *   GPIO32 : Inverter Heatsink NTC Thermistor (10k, B=3950)
 *   GPIO33 : LDR Irradiance Reference (0..1000 W/m^2)
 *   GPIO4  : DHT22 Ambient Temperature & Humidity
 *   GPIO14 : Hardware E-Stop Pushbutton (INPUT_PULLUP, active LOW ISR)
 *   GPIO26 : Load Contactor Relay (NO, fail-safe open on LOW)
 *   GPIO27 : PV Charge Relay
 *   GPIO25 : Cooling Fan PWM (25 kHz LEDC)
 *   GPIO13 : Local Audible Alarm Buzzer
 *   GPIO21/22 : SSD1306 128x64 OLED Display (I2C 0x3C)
 *
 * ZERO delay() in loop() — deterministic non-blocking millis() scheduler.
 */

#include <Arduino.h>
#include <WiFi.h>
#include <Wire.h>
#include <DHT.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <esp_task_wdt.h>
#include <cmath>

// ---------------- Pin Map ----------------
constexpr uint8_t PIN_BATT_V     = 34;
constexpr uint8_t PIN_BATT_I     = 35;
constexpr uint8_t PIN_NTC_TEMP   = 32;
constexpr uint8_t PIN_LDR_IRRAD  = 33;
constexpr uint8_t PIN_DHT22      = 4;
constexpr uint8_t PIN_ESTOP      = 14;
constexpr uint8_t PIN_RELAY_LOAD = 26;
constexpr uint8_t PIN_RELAY_CHG  = 27;
constexpr uint8_t PIN_FAN_PWM    = 25;
constexpr uint8_t PIN_BUZZER     = 13;
constexpr uint8_t PIN_I2C_SDA    = 21;
constexpr uint8_t PIN_I2C_SCL    = 22;

// ---------------- Thresholds ----------------
constexpr float OVERLOAD_TRIP_A  = 105.0f;
constexpr float OVERHEAT_TRIP_C  = 75.0f;
constexpr float FAN_ON_C         = 45.0f;
constexpr float FAN_OFF_C        = 38.0f;
constexpr float FAN_MAX_C        = 65.0f;
constexpr float LOW_SOC_CUTOFF   = 15.0f;

// ---------------- FSM & TinyML Enums ----------------
enum class FsmState { NORMAL, LOAD_SHEDDING, OVERHEAT, OVERLOAD_TRIP, SENSOR_FAULT, OFFLINE_AUTONOMOUS };
enum class TinyMlClass { NORMAL, PV_SOILING, INVERTER_OVERHEAT, BATTERY_DEGRADATION, OVERLOAD_SHORT, SENSOR_FAULT };

const char* fsmStr(FsmState s) {
  switch (s) {
    case FsmState::NORMAL:             return "NORMAL";
    case FsmState::LOAD_SHEDDING:      return "LOAD_SHEDDING";
    case FsmState::OVERHEAT:           return "OVERHEAT";
    case FsmState::OVERLOAD_TRIP:      return "OVERLOAD_TRIP";
    case FsmState::SENSOR_FAULT:       return "SENSOR_FAULT";
    case FsmState::OFFLINE_AUTONOMOUS: return "OFFLINE_AUTO";
    default:                           return "UNKNOWN";
  }
}

const char* mlStr(TinyMlClass c) {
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

// ---------------- Offline Ring Buffer ----------------
struct TelemetryRec {
  uint32_t seq;
  float battV, battI, socPct, pBattKw, tInvC, tAmbC, humPct;
  bool loadRelay, chgRelay;
  uint8_t fanPct;
  FsmState fsm;
  TinyMlClass mlClass;
  float mlConf;
  uint32_t mlUs;
};

struct RingBuffer {
  static constexpr size_t CAP = 32;
  TelemetryRec buf[CAP];
  size_t head = 0, tail = 0, count = 0;

  void push(const TelemetryRec& r) {
    buf[head] = r;
    head = (head + 1) % CAP;
    if (count < CAP) count++;
    else tail = (tail + 1) % CAP;
  }

  bool pop(TelemetryRec& out) {
    if (count == 0) return false;
    out = buf[tail];
    tail = (tail + 1) % CAP;
    count--;
    return true;
  }
};

RingBuffer g_ring;

// ---------------- Peripherals & State ----------------
DHT dht(PIN_DHT22, DHT22);
Adafruit_SSD1306 oled(128, 64, &Wire, -1);
bool g_oledOk = false;

volatile bool g_estopIrq = false;
void IRAM_ATTR estopIsr() {
  g_estopIrq = (digitalRead(PIN_ESTOP) == LOW);
}

FsmState    g_state      = FsmState::NORMAL;
TinyMlClass g_mlClass    = TinyMlClass::NORMAL;
float       g_mlConf     = 0.96f;
uint32_t    g_mlUs       = 0;
bool        g_tripLatch  = false;
bool        g_fanActive  = false;
bool        g_loadRelay  = true;
bool        g_chgRelay   = true;
uint8_t     g_fanDuty    = 0;
bool        g_buzzer     = false;

float g_battV = 50.0f, g_battI = 30.0f, g_soc = 70.0f, g_pBattKw = 1.5f;
float g_tInvC = 42.0f, g_tAmbC = 27.5f, g_humPct = 58.0f, g_irrad = 600.0f;
bool  g_sensorOk = true;
uint32_t g_seq = 0;

uint32_t g_lastCtrlMs = 0, g_lastMlMs = 0, g_lastTelMs = 0, g_lastOledMs = 0, g_lastDhtMs = 0;

// ---------------- Steinhart-Hart NTC ----------------
float readNtcCelsius(uint16_t raw) {
  if (raw <= 15 || raw >= 4080) return NAN;
  float rNtc = 10000.0f * (float)raw / (4095.0f - (float)raw);
  float invT = (1.0f / 298.15f) + (1.0f / 3950.0f) * logf(rNtc / 10000.0f);
  return (1.0f / invT) - 273.15f;
}

// ---------------- On-Device TinyML Classifier ----------------
void runTinyMl() {
  uint32_t t0 = micros();
  float logits[6] = {3.6f, 0, 0, 0, 0, 0};

  if (!g_sensorOk || isnan(g_tInvC) || g_battV < 15.0f || g_battV > 72.0f) {
    logits[5] += 9.5f; // SENSOR_FAULT
  }
  float absI = fabsf(g_battI);
  if (absI > 95.0f) {
    logits[4] += 6.5f + 0.08f * (absI - 95.0f); // OVERLOAD_SHORT
  }
  float dT = g_tInvC - g_tAmbC;
  if (g_tInvC > 65.0f || dT > 38.0f) {
    logits[2] += 5.8f + 0.15f * max(g_tInvC - 65.0f, dT - 38.0f); // INVERTER_OVERHEAT
  }
  float expV = 45.8f + 0.082f * g_soc;
  if (absI > 15.0f && absI <= 95.0f && (expV - g_battV) > 3.2f) {
    logits[3] += 5.2f + 0.65f * ((expV - g_battV) - 3.2f); // BATTERY_DEGRADATION
  }
  if (g_irrad > 250.0f && g_irrad < 520.0f && g_battI > 5.0f && g_tInvC < 60.0f) {
    logits[1] += 5.4f; // PV_SOILING
  }

  int best = 0;
  for (int i = 1; i < 6; ++i) if (logits[i] > logits[best]) best = i;
  float sumE = 0.0f;
  for (int i = 0; i < 6; ++i) sumE += expf(logits[i] - logits[best]);
  g_mlClass = static_cast<TinyMlClass>(best);
  g_mlConf  = min(0.995f, 1.0f / sumE);
  g_mlUs    = micros() - t0;
}

void sampleAndControl(uint32_t now) {
  uint16_t rawV   = analogRead(PIN_BATT_V);
  uint16_t rawI   = analogRead(PIN_BATT_I);
  uint16_t rawNtc = analogRead(PIN_NTC_TEMP);
  uint16_t rawLdr = analogRead(PIN_LDR_IRRAD);

  // 2-Point Calibrated Conversions
  g_battV   = (float)rawV * (62.2286f / 4095.0f);
  g_battI   = -150.0f + (float)rawI * (300.0f / 4095.0f);
  g_irrad   = (float)rawLdr * (1000.0f / 4095.0f);
  g_tInvC   = readNtcCelsius(rawNtc);
  g_soc     = constrain((g_battV - 44.0f) / 10.4f * 100.0f, 0.0f, 100.0f);
  g_pBattKw = (g_battV * g_battI) / 1000.0f;

  if (now - g_lastDhtMs >= 2000) {
    g_lastDhtMs = now;
    float t = dht.readTemperature();
    float h = dht.readHumidity();
    if (!isnan(t) && !isnan(h)) { g_tAmbC = t; g_humPct = h; }
  }

  g_sensorOk = !isnan(g_tInvC) && rawV > 5 && rawV < 4090;
  bool estop = g_estopIrq || (digitalRead(PIN_ESTOP) == LOW);

  if (estop || fabsf(g_battI) > OVERLOAD_TRIP_A) {
    g_tripLatch = true;
  }

  if (g_tripLatch) {
    g_state     = FsmState::OVERLOAD_TRIP;
    g_loadRelay = false;
    g_chgRelay  = false;
    g_fanDuty   = 100;
    g_buzzer    = true;
  } else if (!g_sensorOk) {
    g_state   = FsmState::SENSOR_FAULT;
    g_fanDuty = 100;
    g_buzzer  = true;
  } else if (g_tInvC >= OVERHEAT_TRIP_C) {
    g_state     = FsmState::OVERHEAT;
    g_loadRelay = false;
    g_fanDuty   = 100;
    g_buzzer    = true;
    g_fanActive = true;
  } else {
    g_state     = (WiFi.status() == WL_CONNECTED) ? FsmState::NORMAL : FsmState::OFFLINE_AUTONOMOUS;
    g_loadRelay = (g_soc >= LOW_SOC_CUTOFF);
    g_chgRelay  = (g_irrad > 80.0f && g_soc < 98.0f);
    g_buzzer    = !g_loadRelay;

    if (!g_fanActive && g_tInvC >= FAN_ON_C) g_fanActive = true;
    else if (g_fanActive && g_tInvC <= FAN_OFF_C) g_fanActive = false;

    if (!g_fanActive) g_fanDuty = 0;
    else if (g_tInvC >= FAN_MAX_C) g_fanDuty = 100;
    else g_fanDuty = (uint8_t)(35.0f + ((g_tInvC - FAN_OFF_C) / (FAN_MAX_C - FAN_OFF_C)) * 65.0f);
  }

  digitalWrite(PIN_RELAY_LOAD, g_loadRelay ? HIGH : LOW);
  digitalWrite(PIN_RELAY_CHG,  g_chgRelay  ? HIGH : LOW);
  digitalWrite(PIN_BUZZER,     g_buzzer    ? HIGH : LOW);
#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcWrite(PIN_FAN_PWM, (g_fanDuty * 255) / 100);
#else
  ledcWrite(0, (g_fanDuty * 255) / 100);
#endif
}

static void printTelemetryJson(const TelemetryRec& r, bool backfill) {
  Serial.printf(
    "{\"topic\":\"shams/zA/inv01/telemetry\",\"seq\":%u,\"batteryV\":%.2f,\"batteryI\":%.2f,"
    "\"socPct\":%.1f,\"pBattKw\":%.2f,\"tInverterC\":%.1f,\"tAmbientC\":%.1f,\"humidityPct\":%.1f,"
    "\"loadRelay\":%s,\"chargeRelay\":%s,\"fanDutyPct\":%u,\"fsm\":\"%s\","
    "\"tinymlClass\":\"%s\",\"tinymlConfidence\":%.2f,\"tinymlLatencyUs\":%u,"
    "\"bufferedCount\":%u,\"backfill\":%s}\n",
    r.seq, r.battV, r.battI, r.socPct, r.pBattKw,
    isnan(r.tInvC) ? -999.0f : r.tInvC, r.tAmbC, r.humPct,
    r.loadRelay ? "true" : "false", r.chgRelay ? "true" : "false",
    r.fanPct, fsmStr(r.fsm), mlStr(r.mlClass), r.mlConf, r.mlUs,
    (unsigned)g_ring.count, backfill ? "true" : "false"
  );
}

void emitTelemetry() {
  TelemetryRec rec{
    ++g_seq, g_battV, g_battI, g_soc, g_pBattKw, g_tInvC, g_tAmbC, g_humPct,
    g_loadRelay, g_chgRelay, g_fanDuty, g_state, g_mlClass, g_mlConf, g_mlUs
  };

  if (WiFi.status() == WL_CONNECTED) {
    TelemetryRec oldRec;
    while (g_ring.pop(oldRec)) {
      printTelemetryJson(oldRec, true);
    }
    printTelemetryJson(rec, false);
  } else {
    g_ring.push(rec);
    Serial.printf("[OFFLINE] Buffered seq=%u (ring=%u/%u) | Local FSM=%s | Relay=%s\n",
                  rec.seq, (unsigned)g_ring.count, (unsigned)RingBuffer::CAP,
                  fsmStr(g_state), g_loadRelay ? "CLOSED" : "OPEN");
  }
}

void updateOled() {
  if (!g_oledOk) return;
  oled.clearDisplay();
  oled.setCursor(0, 0);
  oled.printf("SHAMS %s", fsmStr(g_state));
  oled.setCursor(0, 16);
  oled.printf("V:%.1fV I:%.1fA", g_battV, g_battI);
  oled.setCursor(0, 32);
  oled.printf("T:%.1fC FAN:%u%%", isnan(g_tInvC) ? 0.0f : g_tInvC, g_fanDuty);
  oled.setCursor(0, 48);
  oled.printf("ML:%s", mlStr(g_mlClass));
  oled.display();
}

void setup() {
  Serial.begin(115200);
  analogReadResolution(12);
  analogSetAttenuation(ADC_11db);

  pinMode(PIN_ESTOP, INPUT_PULLUP);
  attachInterrupt(digitalPinToInterrupt(PIN_ESTOP), estopIsr, CHANGE);

  pinMode(PIN_RELAY_LOAD, OUTPUT);
  pinMode(PIN_RELAY_CHG, OUTPUT);
  pinMode(PIN_BUZZER, OUTPUT);
  digitalWrite(PIN_RELAY_LOAD, LOW);
  digitalWrite(PIN_RELAY_CHG, LOW);
  digitalWrite(PIN_BUZZER, LOW);

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  ledcAttach(PIN_FAN_PWM, 25000, 8);
  ledcWrite(PIN_FAN_PWM, 0);
#else
  ledcSetup(0, 25000, 8);
  ledcAttachPin(PIN_FAN_PWM, 0);
  ledcWrite(0, 0);
#endif

  dht.begin();
  Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
  g_oledOk = oled.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  if (g_oledOk) {
    oled.clearDisplay();
    oled.setTextSize(1);
    oled.setTextColor(SSD1306_WHITE);
    oled.println("SHAMS-Guard Booting...");
    oled.display();
  }

#if defined(ESP_ARDUINO_VERSION_MAJOR) && ESP_ARDUINO_VERSION_MAJOR >= 3
  esp_task_wdt_config_t wdtCfg = {
    .timeout_ms = 8000,
    .idle_core_mask = 0,
    .trigger_panic = true
  };
  esp_task_wdt_reconfigure(&wdtCfg);
  esp_task_wdt_add(nullptr);
#else
  esp_task_wdt_init(8, true);
  esp_task_wdt_add(nullptr);
#endif

  WiFi.mode(WIFI_STA);
  WiFi.begin("Wokwi-GUEST", "", 6);
  Serial.println("[SHAMS-Guard] Zone A Wokwi Firmware Started (Type 'R' in Serial to reset latched trip)");
}

void loop() {
  esp_task_wdt_reset();
  uint32_t now = millis();

  // Serial command 'R' resets latched overload/E-stop trip once safe
  if (Serial.available()) {
    char c = Serial.read();
    if ((c == 'R' || c == 'r') && !g_estopIrq && fabsf(g_battI) <= OVERLOAD_TRIP_A) {
      g_tripLatch = false;
      Serial.println("[SAFETY] Trip reset by operator.");
    }
  }

  if (now - g_lastCtrlMs >= 100)  { g_lastCtrlMs = now; sampleAndControl(now); }
  if (now - g_lastMlMs   >= 1000) { g_lastMlMs   = now; runTinyMl(); }
  if (now - g_lastTelMs  >= 1000) { g_lastTelMs  = now; emitTelemetry(); }
  if (now - g_lastOledMs >= 500)  { g_lastOledMs = now; updateOled(); }
}
