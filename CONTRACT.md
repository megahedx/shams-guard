# SHAMS-Guard — Shared System & API Contract

**Project:** SHAMS-Guard — Physics-Verified AIoT Digital Twin for a Rural Delta Solar Microgrid & Battery Storage System
**Course:** AI 411 — Principles and Design of IoT Systems (Faculty of Artificial Intelligence, Delta University)
**Root Directory:** `/home/amr/Downloads/semester 1/iot/shams-guard`

---

## 1. Three-Zone Architecture & MQTT Topic Taxonomy

Base prefix: `shams/`

- **Zone A (`zA` — Battery & Inverter Room, Hero Zone):** Wi-Fi + MQTT v5 over TLS (`8883`), real ESP32 C++ firmware (Wokwi + native HAL), on-device TinyML.
  - `shams/zA/inv01/telemetry` (QoS 0)
  - `shams/zA/inv01/state` (QoS 1, retained)
  - `shams/zA/inv01/status` (QoS 1, retained, LWT = `"offline"`)
  - `shams/zA/inv01/alarm` (QoS 1)
  - `shams/zA/inv01/cmd` (QoS 1)
- **Zone B (`zB` — Load Center & Metering Cabinet):** CoAP (CON + Observe) bridged via Node-RED to MQTT.
  - `shams/zB/meter01/telemetry`, `shams/zB/meter01/status`, `shams/zB/meter01/alarm`, `shams/zB/meter01/cmd`
- **Zone C (`zC` — Remote PV Array Field, 2.5 km):** LoRaWAN Class A (EU868, deep sleep, compact binary payload decoded by Node-RED).
  - `shams/zC/pv01/telemetry`, `shams/zC/pv01/status`, `shams/zC/pv01/alarm`
- **Security & System Topics:**
  - `shams/sys/security/events` (ACL denials, brute-force, replay, HMAC failure, physics spoofing, client revocation)
  - `shams/sys/twin/balance` (real-time energy conservation balance & residual)

---

## 2. Backend HTTP + WebSocket API (`http://localhost:8000`)

### WebSocket Stream: `ws://localhost:8000/ws/live`
Pushes JSON frames every ~1.0s (and immediately on events/attacks):
```json
{
  "type": "tick",
  "timestamp": "2026-12-14T21:40:00Z",
  "simTime": "21:40",
  "loadShedding": true,
  "brokerOnline": true,
  "zones": {
    "zA": {
      "id": "zA",
      "name": "Battery & Inverter Room",
      "protocol": "Wi-Fi + MQTT/TLS",
      "status": "online",
      "rssi": -54,
      "batteryV": 49.8,
      "batteryI": 72.3,
      "socPct": 68.4,
      "pBattKw": 3.60,
      "tInverterC": 46.2,
      "tAmbientC": 27.5,
      "humidityPct": 58.0,
      "loadRelay": true,
      "chargeRelay": false,
      "fanDutyPct": 65,
      "bufferedCount": 0,
      "tinymlClass": "NORMAL",
      "tinymlConfidence": 0.96,
      "tinymlLatencyUs": 340,
      "autonomyHours": 4.2,
      "seq": 142,
      "hmacValid": true
    },
    "zB": {
      "id": "zB",
      "name": "Load Center & Metering Cabinet",
      "protocol": "CoAP -> MQTT Bridge",
      "status": "online",
      "pLoadReportedKw": 3.35,
      "pLoadTrueKw": 3.35,
      "pLoadEstimatedKw": 3.34,
      "voltageAcV": 228.4,
      "freqHz": 50.01,
      "powerFactor": 0.94,
      "trusted": true,
      "revoked": false,
      "seq": 142,
      "hmacValid": true
    },
    "zC": {
      "id": "zC",
      "name": "Remote PV Array Field",
      "protocol": "LoRaWAN Class A (EU868)",
      "status": "online",
      "irradianceWm2": 0.0,
      "pPvKw": 0.0,
      "tPanelC": 24.1,
      "soilingIndex": 0.08,
      "batteryMv": 3890,
      "sf": 9,
      "airtimeMs": 205.8,
      "dutyCyclePct": 0.023,
      "payloadBytes": 11,
      "seq": 48,
      "hmacValid": true
    }
  },
  "balance": {
    "pPvKw": 0.0,
    "pBattKw": 3.60,
    "pLoadReportedKw": 3.35,
    "pLossKw": 0.25,
    "residualKw": 0.00,
    "residualPct": 0.0,
    "sigmaThresholdKw": 0.45,
    "physicsViolation": false,
    "violationDurationS": 0
  },
  "activeFaults": [],
  "activeAttacks": [],
  "alarms": [
    {
      "id": "ALM-001",
      "severity": "critical",
      "zone": "zB",
      "code": "PHYSICS_VIOLATION_SPOOF",
      "title": "Energy Conservation Violation — Meter Spoof / Illegal Tap",
      "detail": "Reported 0.90 kW vs battery 3.60 kW (residual 2.45 kW > 3σ)",
      "state": "active",
      "timestamp": "2026-12-14T21:40:05Z",
      "rubricTag": "Ch.8 Security (10)"
    }
  ],
  "packets": [
    {
      "id": "PKT-1042",
      "timestamp": "2026-12-14T21:40:00Z",
      "zone": "zA",
      "clientId": "zA_dev",
      "topic": "shams/zA/inv01/telemetry",
      "protocol": "MQTT/TLS",
      "qos": 0,
      "retain": false,
      "bytes": 168,
      "latencyMs": 14,
      "seq": 142,
      "hmacValid": true,
      "verdict": "ALLOW",
      "payloadPreview": "{\"v\":49.8,\"i\":72.3,\"soc\":68.4,\"t_inv\":46.2}"
    }
  ],
  "budgets": {
    "designed": {
      "dataKbPerDay": 1420.0,
      "storageMbPerYear": 518.0,
      "zCBatteryLifeMonths": 38.4,
      "bomTotalEgp": 6850
    },
    "measured": {
      "msgPerSec": 2.4,
      "bytesPerSec": 412,
      "projectedKbPerDay": 1485.0,
      "uptimePct": 99.94,
      "p50LatencyMs": 12.4,
      "p95LatencyMs": 28.1
    }
  }
}
```

### REST Endpoints (`http://localhost:8000/api/...`)
- `GET /api/state` — Returns full current snapshot (same shape as WS tick + history ring buffer of last 120 points).
- `GET /api/history` — Returns last 120 time-series points for charts (`t`, `pPvKw`, `pBattKw`, `pLoadReportedKw`, `pLoadTrueKw`, `tInverterC`, `tInverterTwinC`, `socPct`, `residualKw`).
- `POST /api/faults/{fault_type}` — Body `{"active": true|false}`. Supported `fault_type`:
  - `load_shedding` (toggles night islanded outage mode)
  - `pv_soiling` (khamaseen dust storm soiling)
  - `inverter_overheat` (fan failure / thermal rise)
  - `battery_degradation` (high internal resistance R0)
  - `overload_short` (overcurrent spike → local fail-safe relay trip)
  - `broker_outage` (kills broker → LWT offline, local control continues, ring buffer fills → toggle off to backfill!)
  - `sensor_fault` (corrupted ADC reading)
- `POST /api/attacks/{attack_type}` — Triggers real Red-Team attack scenario:
  - `anonymous_connect` (CONNACK Not Authorized)
  - `plaintext_1883` (Blocked closed port)
  - `acl_cross_zone` (`zC_lns` attempts `shams/zA/inv01/cmd {"loadRelay":false}` → PUBACK 0x87 Not Authorized)
  - `replay_packet` (Replays captured `zA_dev` frame with stale `seq` → Rejected)
  - `hmac_tamper` (Flips 1 byte in payload → HMAC mismatch rejected)
  - `authenticated_spoof` (**THE CLIMAX:** Stolen `zB_gw` creds + valid TLS/ACL/HMAC/seq reports `0.90 kW` during `3.60 kW` discharge → Physics Violation detected → `zB_gw` auto-revoked, switches to physics-estimated load without cutting village power!)
  - `unsigned_ota` (Unsigned firmware manifest pushed to `zA_dev` → Ed25519 signature check rejects)
- `POST /api/reset` — Resets all faults, attacks, revoked clients, and restores nominal state.
- `POST /api/alarms/{alarm_id}/ack` — Acknowledges an alarm (ISA-18.2 workflow).
- `POST /api/alarms/{alarm_id}/shelve` — Shelves an alarm.
- `POST /api/zones/zA/cmd` — Body `{"loadRelay": bool, "chargeRelay": bool, "fanDutyPct": int}` (manual operator override).
- `GET /api/ml/metrics` — Returns real trained TinyML model metrics (accuracy, macro F1, per-class precision/recall/F1, 6×6 confusion matrix, flash bytes, RAM bytes, inference µs, sim-to-real limitations).
- `GET /api/evidence` — Returns Requirements Traceability Matrix (`REQ-F-01`..`REQ-NF-08` mapped to automated test IDs, status, last run timestamp), BOM table (EGP), and hardware protection calculations.
- `POST /api/demo/scenario/{name}` — Seeded deterministic Demo Director presets: `nominal_day`, `load_shedding_night`, `climax_spoof_attack`, `broker_outage_recovery`, `dust_storm_soiling`.
