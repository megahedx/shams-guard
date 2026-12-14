#pragma once

#ifdef ARDUINO_ARCH_ESP32

#include "../../core/shams_core.h"

#include <Arduino.h>
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <DHT.h>
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
#include <esp_task_wdt.h>

namespace shams {

// Hardware ISR flag for active-low E-stop button on GPIO14
static volatile bool g_estopIrqFlag = false;
inline void IRAM_ATTR estopIsr() {
    g_estopIrqFlag = (digitalRead(PIN_ESTOP_BTN) == LOW);
}

class Esp32Hal : public IShamsHal {
public:
    Esp32Hal(PubSubClient& mqttClient, DHT& dht, Adafruit_SSD1306& oled)
        : mqtt_(mqttClient), dht_(dht), oled_(oled) {}

    void begin() {
        // ADC1 12-bit configuration (ADC1 is always safe while Wi-Fi is active; ADC2 is avoided!)
        analogReadResolution(12);
        analogSetAttenuation(ADC_11db);

        pinMode(PIN_ADC_BATT_V, INPUT);
        pinMode(PIN_ADC_BATT_I, INPUT);
        pinMode(PIN_ADC_NTC_TEMP, INPUT);
        pinMode(PIN_ADC_LDR_IRRAD, INPUT);

        // E-stop button with internal pull-up & hardware interrupt
        pinMode(PIN_ESTOP_BTN, INPUT_PULLUP);
        attachInterrupt(digitalPinToInterrupt(PIN_ESTOP_BTN), estopIsr, CHANGE);

        // Actuators: fail-safe default LOW (relays open on boot)
        pinMode(PIN_RELAY_LOAD, OUTPUT);
        pinMode(PIN_RELAY_CHARGE, OUTPUT);
        pinMode(PIN_BUZZER, OUTPUT);
        digitalWrite(PIN_RELAY_LOAD, LOW);
        digitalWrite(PIN_RELAY_CHARGE, LOW);
        digitalWrite(PIN_BUZZER, LOW);

        // Cooling fan PWM (25 kHz, 8-bit resolution on LEDC channel 0)
        ledcSetup(0, 25000, 8);
        ledcAttachPin(PIN_FAN_PWM, 0);
        ledcWrite(0, 0);

        // DHT22 & SSD1306 OLED on I2C GPIO21/22
        dht_.begin();
        Wire.begin(PIN_I2C_SDA, PIN_I2C_SCL);
        oledReady_ = oled_.begin(SSD1306_SWITCHCAPVCC, 0x3C);
        if (oledReady_) {
            oled_.clearDisplay();
            oled_.setTextSize(1);
            oled_.setTextColor(SSD1306_WHITE);
            oled_.display();
        }

        // Hardware Task Watchdog Timer (8 s timeout, panic/reboot if hung)
        esp_task_wdt_init(8, true);
        esp_task_wdt_add(nullptr);
    }

    uint32_t millis() const override { return ::millis(); }
    uint32_t micros() const override { return ::micros(); }

    uint16_t readAdcRaw(AdcChannel ch) const override {
        switch (ch) {
            case AdcChannel::BATT_VOLTAGE:   return static_cast<uint16_t>(analogRead(PIN_ADC_BATT_V));
            case AdcChannel::BATT_CURRENT:   return static_cast<uint16_t>(analogRead(PIN_ADC_BATT_I));
            case AdcChannel::NTC_HEATSINK:   return static_cast<uint16_t>(analogRead(PIN_ADC_NTC_TEMP));
            case AdcChannel::LDR_IRRADIANCE: return static_cast<uint16_t>(analogRead(PIN_ADC_LDR_IRRAD));
            default: return 0;
        }
    }

    bool readDht22(float& tempC, float& humidityPct) const override {
        // Rate-limit DHT22 reads to >= 2000 ms (non-blocking cache)
        uint32_t now = ::millis();
        if (now - lastDhtReadMs_ >= 2000) {
            lastDhtReadMs_ = now;
            float t = dht_.readTemperature();
            float h = dht_.readHumidity();
            if (!isnan(t) && !isnan(h)) {
                cachedTempC_ = t;
                cachedHumPct_ = h;
                dhtValid_ = true;
            }
        }
        if (!dhtValid_) return false;
        tempC = cachedTempC_;
        humidityPct = cachedHumPct_;
        return true;
    }

    bool readEstopActive() const override {
        return g_estopIrqFlag || (digitalRead(PIN_ESTOP_BTN) == LOW);
    }

    void setLoadRelay(bool energized) override {
        digitalWrite(PIN_RELAY_LOAD, energized ? HIGH : LOW);
    }

    void setChargeRelay(bool energized) override {
        digitalWrite(PIN_RELAY_CHARGE, energized ? HIGH : LOW);
    }

    void setFanPwm(uint8_t dutyPct) override {
        uint8_t clamped = dutyPct > 100 ? 100 : dutyPct;
        uint32_t duty8 = (static_cast<uint32_t>(clamped) * 255U) / 100U;
        ledcWrite(0, duty8);
    }

    void setBuzzer(bool on) override {
        digitalWrite(PIN_BUZZER, on ? HIGH : LOW);
    }

    bool isMqttConnected() const override {
        return WiFi.status() == WL_CONNECTED && mqtt_.connected();
    }

    bool publishMqtt(const char* topic, const char* payload, uint8_t /*qos*/, bool retain) override {
        if (!isMqttConnected()) return false;
        return mqtt_.publish(topic, payload, retain);
    }

    void updateOled(const char* l1, const char* l2, const char* l3, const char* l4) override {
        if (!oledReady_) return;
        oled_.clearDisplay();
        oled_.setCursor(0, 0);
        oled_.println(l1);
        oled_.setCursor(0, 16);
        oled_.println(l2);
        oled_.setCursor(0, 32);
        oled_.println(l3);
        oled_.setCursor(0, 48);
        oled_.println(l4);
        oled_.display();
    }

    void feedWatchdog() override {
        esp_task_wdt_reset();
    }

private:
    PubSubClient& mqtt_;
    DHT& dht_;
    Adafruit_SSD1306& oled_;
    bool oledReady_ = false;
    mutable uint32_t lastDhtReadMs_ = 0;
    mutable float cachedTempC_ = 26.0f;
    mutable float cachedHumPct_ = 55.0f;
    mutable bool dhtValid_ = false;
};

} // namespace shams

#endif // ARDUINO_ARCH_ESP32
