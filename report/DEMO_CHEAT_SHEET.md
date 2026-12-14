# SHAMS-Guard — Zero-Prior-Knowledge Demo Cheat Sheet (AI 411)

> **Relax!** You do NOT need to have attended a single IoT lecture to ace this demo. Read this 1-page cheat sheet once before presenting. Every technical term is explained in plain English, and every click has exact words you can say out loud.

---

## What Is SHAMS-Guard in One Sentence?
It is a **smart safety brain for a rural Egyptian village solar power station** that keeps the lights on during load shedding, protects the battery/inverter even if the internet dies, and uses **basic laws of physics** to catch hackers who try to fake electricity meter readings.

---

## The 3 Zones (Memorize Just This!)
Think of the village solar station as 3 places:
1. **Zone A — Battery & Inverter Room (The Hero):** Uses **Wi-Fi + MQTT** because it has mains power and needs fast 1-second updates and safety switches. Runs our real **ESP32 C++ firmware**.
2. **Zone B — Load Center / Electricity Meter:** Uses **CoAP** (lightweight internet protocol for simple meters) bridged to MQTT. Measures how much power the village is using.
3. **Zone C — Solar Panels 2.5 km Away in the Field:** Uses **LoRaWAN** (long-range, super-low-power radio) because Wi-Fi can't reach 2.5 km and it runs on **one small 18650 battery for 38.4 months** (over 3 years!).

---

## 5-Minute Click-by-Click Live Demo Script

### Minute 0:00 – 1:00 | Show Normal Operation & Architecture
- **Click:** Demo Director → **`Nominal Day`** (or show the live dashboard).
- **Say:** *"This is SHAMS-Guard, our 3-zone solar microgrid Digital Twin. Zone A is the battery and inverter room on Wi-Fi/MQTT with TLS encryption, Zone B is the village load meter on CoAP, and Zone C is the solar panel field 2.5 km away on LoRaWAN."*
- **Point at the Energy Balance bar:** *"Notice the power coming from the solar panels and battery equals the power going to the village plus small heat loss — the residual is zero."*

### Minute 1:00 – 2:00 | Show Load Shedding & Offline Resilience
- **Click:** Demo Director → **`Broker Outage Recovery`** (or toggle **`Broker Outage`** ON, wait 5 seconds, then toggle OFF).
- **Say:** *"Rural internet drops all the time. Watch what happens when our MQTT server goes offline: the broker marks Zone A 'offline' using Last Will & Testament, **but the village lights stay ON** because our ESP32 runs local safety logic without needing the cloud. Meanwhile, it saves readings in an offline ring buffer—and when the server comes back, all missed readings automatically backfill with zero data loss."*

### Minute 2:00 – 3:00 | Show Real ESP32 Hardware (Wokwi) + TinyML
- **Show:** The **Wokwi ESP32 tab** (or run `make test` in `firmware/` showing `48 passed, 0 failed`).
- **Click in Wokwi:** Drag the NTC temperature sensor above **45 °C** (cyan fan LED turns on) → drag above **75 °C** or turn the Current knob above 85% (Load Relay clicks OPEN, buzzer alarms, OLED shows `OVERLOAD_TRIP` / `INVERTER_OVERHEAT`).
- **Say:** *"This is real C++17 firmware with zero `delay()` calls and an 8-second hardware watchdog. Even on a tiny ESP32, our on-device TinyML model classifies 6 faults—like dust soiling or overheat—in under 1 millisecond using just 2.5 KB of flash."*

### Minute 3:00 – 4:30 | THE CLIMAX — Catching an Authenticated Hacker with Physics!
- **Click:** Demo Director → **`Climax Spoof Attack`** (or Red-Team → **`Authenticated Spoof`**).
- **Say:** *"Now for our favorite part—Chapter 8 security. First, notice anonymous logins and unencrypted port 1883 are completely blocked, and replayed or tampered packets are rejected by HMAC and sequence numbers. **But what if a hacker steals the real password and certificate of the Zone B meter?**"*
- **Point at the red `PHYSICS_VIOLATION_SPOOF` alarm:** *"Here, the attacker sends a 100% valid, encrypted, signed packet claiming the village is only using **0.90 kW**—while Zone A's battery is clearly discharging **3.60 kW**! Cryptography can't catch a lying sensor, **but physics can.** Our Digital Twin spots the 2.45 kW energy conservation violation, automatically revokes the hacked meter's access on Mosquitto, and switches to the physics-estimated load so the village keeps its power!"*

### Minute 4:30 – 5:00 | Wrap-Up with Real Engineering Numbers
- **Show:** The **Evidence / Budgets** tab (or the KPI boxes at the top of the report).
- **Say:** *"Everything is backed by real engineering budgets: **38.4 months** battery life for Zone C, **1,420 KB/day** total data, **6,850 EGP** total hardware BOM, and **48/48 passing** native C++ unit tests. Thank you—we're happy to take questions!"*

---

## Top 15 Professor Questions (Short, Confident 2-Sentence Answers)

1. **Q: Why did you use 3 different protocols (MQTT, CoAP, LoRaWAN) instead of just Wi-Fi everywhere?**
   - **A:** Each zone has different physical constraints: Zone A has mains power and needs 1-second bidirectional control, so Wi-Fi + MQTT/TLS fits best. Zone C is 2.5 km away on a single battery where Wi-Fi cannot reach, so LoRaWAN Class A gives us 2.5 km range and 38.4 months of battery life.

2. **Q: Why did you connect all 4 analog sensors to GPIO32–35 instead of other pins?**
   - **A:** On the ESP32, the Wi-Fi radio shares hardware with ADC2, so reading ADC2 pins while Wi-Fi is active fails or returns garbage. GPIO32–35 belong to **ADC1**, which works reliably at the same time as Wi-Fi.

3. **Q: How do you safely measure a 48 V battery on a 3.3 V ESP32 pin without burning the board?**
   - **A:** We use a 100 kΩ / 5.6 kΩ resistor voltage divider that scales 58.4 V peak battery voltage down to 3.097 V—safely below 3.3 V—dissipating only 32 mW. We also add a 3.3 V TVS diode clamp (`SMAJ3.3A`) to block voltage spikes.

4. **Q: Why can't the ESP32 drive the 5 V relay coil directly from GPIO26?**
   - **A:** An ESP32 GPIO pin safely supplies only 12 mA, whereas the relay coil draws 70 mA at 5 V. We use an NPN transistor (`2N2222`) with a 1 kΩ base resistor as a switch, plus a `1N4007` flyback diode across the coil to absorb inductive kickback when turning off.

5. **Q: What does "fail-safe" mean for your load relay?**
   - **A:** We wire the load contactor to its Normally Open (NO) terminals, so it needs power from GPIO26 to stay closed. If the ESP32 crashes, loses power, detects >105 A overload, or someone hits the E-stop button, the pin drops LOW and the relay physically opens to protect the inverter.

6. **Q: Why do you forbid `delay()` in the firmware?**
   - **A:** `delay()` freezes the entire CPU, which would delay overcurrent protection, block E-stop handling, and trigger the watchdog reset. Instead, we use a non-blocking `millis()` scheduler so safety checks run every 100 ms even while Wi-Fi or MQTT is reconnecting.

7. **Q: What happens if the firmware hangs or crashes in the field?**
   - **A:** We enabled the ESP32 hardware Task Watchdog Timer (`esp_task_wdt`) with an 8-second timeout. If the main loop ever stalls for 8 seconds, the hardware automatically reboots the chip into a safe state with relays open.

8. **Q: Why use hysteresis (ON at 45 °C, OFF at 38 °C) for the cooling fan instead of a single threshold like 45 °C?**
   - **A:** A single threshold causes rapid on-off chattering when temperature hovers around 45 °C, wearing out the fan and MOSFET. The 7 °C deadband between 45 °C and 38 °C ensures smooth, stable cooling.

9. **Q: What happens if the internet or MQTT broker goes down during the night?**
   - **A:** The ESP32 enters `OFFLINE_AUTONOMOUS` mode: local fan control, overcurrent trip, and low-battery protection keep working without the cloud. Telemetry is saved in a 64-slot ring buffer and automatically backfilled in FIFO order when the broker reconnects.

10. **Q: How does the dashboard know immediately if a device lost power or crashed?**
    - **A:** Every device registers an MQTT **Last Will and Testament (LWT)** on its `status` topic (`"offline"`, QoS 1, retained) when connecting. If the broker stops receiving keepalives, the broker immediately publishes `"offline"` to alert the dashboard.

11. **Q: Why do you need HMAC-SHA256 and sequence numbers if you already use TLS on port 8883?**
    - **A:** TLS only protects the network pipe between the device and the broker, not end-to-end message integrity or command replay. Adding a monotonic `seq` counter stops replay attacks, and HMAC-SHA256 detects any 1-byte tampering even inside the broker or bridge.

12. **Q: Explain the "Physics-Principle" attack detection simply.**
    - **A:** Energy cannot be created or destroyed: solar power plus battery power must equal village load plus inverter heat loss. If a hacked meter claims the village is using 0.90 kW while the battery is supplying 3.60 kW, the 2.45 kW mismatch proves the meter is lying—even if its password and encryption are valid.

13. **Q: How did you calculate 38.4 months of battery life for Zone C?**
    - **A:** Zone C wakes up for less than 1 second every 15 minutes to send an 11-byte LoRaWAN packet (`205.8 ms` airtime) and spends 99.9% of the time in `52.5 µA` deep sleep. That gives an average current of `0.0909 mA`, so a 3,000 mAh 18650 cell (2,550 mAh usable) lasts 28,053 hours, or 38.4 months.

14. **Q: How did you test your C++ firmware without having a physical solar power station?**
    - **A:** We separated the firmware core from the hardware using a Hardware Abstraction Layer (`IShamsHal`). That lets us run the exact same C++17 code on both the ESP32/Wokwi and on Linux, where 48 automated unit tests verify calibration, hysteresis, overload trip, ring buffer, TinyML, HMAC, and OTA security.

15. **Q: What would you change before deploying this to a real village in the Delta?**
    - **A:** Four things: add hardware RC filters and 16-sample oversampling for real inverter EMI noise, replace the PCB relay with a DC-rated magnetic-blowout contactor for 48 V/100 A arcs, collect 30 days of real field data to fine-tune TinyML, and store TLS keys inside ESP32 Flash Encryption / ATECC608A.
