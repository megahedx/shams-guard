#ifdef ARDUINO_ARCH_ESP32

#include "esp32_hal.h"
#include <ArduinoJson.h>

// ============================================================================
// Network & MQTT TLS Configuration (Replace with site credentials in production)
// ============================================================================
static const char* WIFI_SSID     = "Wokwi-GUEST";
static const char* WIFI_PASS     = "";
static const char* MQTT_HOST     = "192.168.1.100";
static const uint16_t MQTT_PORT  = 8883; // TLS-only Mosquitto
static const char* MQTT_CLIENTID = "zA_dev";
static const char* MQTT_USER     = "zA_dev";
static const char* MQTT_PASS     = "shams-zA-strong-pass";

// Root CA certificate placeholder (pin to site CA in production)
static const char* ROOT_CA_PEM = R"EOF(
-----BEGIN CERTIFICATE-----
MIIFazCCA1OgAwIBAgIRAIIQz7DSQONZRGPgu2OCiwAwDQYJKoZIhvcNAQELBQAw
-----END CERTIFICATE-----
)EOF";

WiFiClientSecure tlsClient;
PubSubClient     mqttClient(tlsClient);
DHT              dhtSensor(shams::PIN_DHT22_DATA, DHT22);
Adafruit_SSD1306 oledDisplay(128, 64, &Wire, -1);

shams::Esp32Hal        g_hal(mqttClient, dhtSensor, oledDisplay);
shams::ShamsController g_ctrl(g_hal);

static uint32_t g_lastReconnectAttemptMs = 0;

void onMqttMessage(char* topic, byte* payload, unsigned int length) {
    if (strcmp(topic, shams::TOPIC_ZA_CMD) != 0) return;

    StaticJsonDocument<256> doc;
    DeserializationError err = deserializeJson(doc, payload, length);
    if (err) return;

    uint32_t seq     = doc["seq"] | 0;
    bool loadRelay   = doc["loadRelay"] | true;
    bool chargeRelay = doc["chargeRelay"] | true;
    int fanDuty      = doc["fanDutyPct"] | -1;
    const char* hmac = doc["hmac"] | "";

    shams::CmdResult res = g_ctrl.handleCommand(seq, loadRelay, chargeRelay, fanDuty, hmac);
    Serial.printf("[CMD] seq=%u result=%u\n", seq, static_cast<unsigned>(res));
}

void maintainConnectivityNonBlocking() {
    uint32_t now = millis();
    if (WiFi.status() != WL_CONNECTED) {
        if (now - g_lastReconnectAttemptMs >= 5000) {
            g_lastReconnectAttemptMs = now;
            WiFi.begin(WIFI_SSID, WIFI_PASS);
        }
        return;
    }

    if (!mqttClient.connected()) {
        if (now - g_lastReconnectAttemptMs >= 5000) {
            g_lastReconnectAttemptMs = now;
            // Connect with Last Will & Testament (LWT) on shams/zA/inv01/status = "offline"
            bool ok = mqttClient.connect(
                MQTT_CLIENTID,
                MQTT_USER,
                MQTT_PASS,
                shams::TOPIC_ZA_STATUS,
                1,      // QoS 1
                true,   // Retained
                "offline"
            );
            if (ok) {
                mqttClient.publish(shams::TOPIC_ZA_STATUS, "online", true);
                mqttClient.subscribe(shams::TOPIC_ZA_CMD, 1);
                Serial.println("[MQTT] Connected over TLS 8883, LWT armed.");
            }
        }
    } else {
        mqttClient.loop();
    }
}

void setup() {
    Serial.begin(115200);
    g_hal.begin();

    WiFi.mode(WIFI_STA);
    WiFi.begin(WIFI_SSID, WIFI_PASS);

    tlsClient.setCACert(ROOT_CA_PEM);
    mqttClient.setServer(MQTT_HOST, MQTT_PORT);
    mqttClient.setBufferSize(1024);
    mqttClient.setCallback(onMqttMessage);

    Serial.println("[SHAMS-Guard] Zone A Dual-Target Firmware Booted (ZERO delay() loop)");
}

void loop() {
    // Non-blocking network maintenance + deterministic local control tick
    maintainConnectivityNonBlocking();
    g_ctrl.tick();
}

#endif // ARDUINO_ARCH_ESP32
