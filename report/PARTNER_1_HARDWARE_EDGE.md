# SHAMS-Guard — Partner 1 Study & Demo Guide
## Your Role: **System Overview, Hardware, Firmware & Budgets**

*(Read this once — takes ~10 minutes. Assumes zero prior IoT lectures.)*

---

### 1. The Whole Project in 3 Simple Sentences (Your Opening Pitch)
> "We built **SHAMS-Guard**, a smart monitoring and safety system for a **small village solar-power station** in the Delta that keeps electricity running during Egypt's power cuts (load shedding). It has **3 zones**—a Battery & Inverter Room, a Load/Metering Cabinet, and a Remote Solar Panel Field—connected over real IoT protocols to a live control console. Because we don't have physical boards on the desk, we built it **Software-in-the-Loop (SIL)**: the exact same ESP32 C++ firmware runs on a simulated ESP32 circuit in Wokwi and passes 48 automated unit tests, so flashing a real $5 ESP32 requires zero code changes."

---

### 2. The 5 Concepts You Need to Know (Plain English)

#### A. Why 3 Zones & 3 Different Wireless Protocols? *(Chapter 5 — huge rubric points!)*
Don't use Wi-Fi for everything — each zone picks the right tool for its distance and power:
1. **Zone A — Battery & Inverter Room (`Wi-Fi + MQTT over TLS`):** Has wall power and sits indoors. Needs fast 1-second updates and reliable two-way control → **Wi-Fi + MQTT**.
2. **Zone B — Load Center & Smart Meter (`CoAP → Node-RED → MQTT`):** A small, constrained meter sending lightweight UDP messages. **Node-RED** translates CoAP into MQTT for the main broker.
3. **Zone C — Remote Solar Field, 2.5 km away (`LoRaWAN Class A + Deep Sleep`):** Too far for Wi-Fi and runs on a small battery. Sends tiny **11-byte** packets every few minutes and sleeps the rest of the time → battery lasts **~38 months**.

#### B. The ESP32 Circuit & Why We Need Protection *(Chapter 3 & 4 — 15 marks!)*
Look at the **Hardware & Protection** tab and **Wokwi** tab:
- **Why GPIO32, 33, 34, 35 for analog sensors?** On an ESP32 chip, **ADC2 stops working when Wi-Fi is turned on**. So all 4 analog sensors *must* be on **ADC1** (`GPIO32–35`). *(Professors LOVE this answer!)*
- **Voltage Divider (`GPIO34`):** The battery is `48–60 V`, which would instantly fry a `3.3 V` ESP32 pin. Two resistors (`100 kΩ` and `5.6 kΩ`) divide `58 V` down to a safe `3.08 V`, plus a `3.3 V TVS diode` protects against voltage spikes.
- **Relay Protection (`GPIO26`, `GPIO27`):** An ESP32 pin can only output ~20 mA, but a relay coil needs ~70 mA. So we use an **optocoupler (`PC817`)** to isolate the chip, and a **`1N4007` flyback diode** across the relay coil to absorb the reverse voltage spike when the coil turns off.
- **Fail-Safe Design:** The main load relay (`K1`, `GPIO26`) is **Normally Open (NO)**—if the ESP32 dies or loses power, the relay opens safely instead of staying stuck closed. The E-stop button (`GPIO14`) is **Normally Closed (NC)**—if someone cuts the wire, the system immediately trips to safe mode.

#### C. How the ESP32 Firmware Works *(Chapter 3 & 9 — 14 marks!)*
- **Zero `delay()` calls:** Instead of freezing the chip with `delay(1000)`, it uses **non-blocking `millis()` timers** so it can always watch for emergencies (overcurrent/E-stop) immediately.
- **Hysteresis Fan Control:** Fan turns ON at **45 °C** and turns OFF at **38 °C**. That 7 °C gap (*hysteresis*) stops the fan from rapidly flickering ON/OFF when temperature sits right at 45 °C.
- **Watchdog Timer (8 s):** If the code ever freezes, the hardware watchdog automatically reboots the ESP32.
- **Offline Autonomy & Ring Buffer:** If Wi-Fi or the MQTT broker dies, the ESP32 **keeps protecting the battery and running the fan locally**, stores missed readings in a **ring buffer**, and automatically **backfills** them when the network returns.
- **Dual-Target HAL:** The core C++ logic (`firmware/core/shams_core.cpp`) is separated from hardware pins, so we ran **48/48 native C++ unit tests** on Linux before running it on Wokwi.

#### D. 2-Point Sensor Calibration *(Chapter 4)*
Real sensors drift slightly. We measure two known reference points (e.g., 0 V and 50 V) to compute `gain` (slope) and `offset`, so the ESP32 converts raw 12-bit ADC numbers (`0–4095`) into accurate Volts/Amps.

#### E. Engineering Budgets *(Chapter 9 — 8 marks!)*
- **Data Budget:** Designed for `1,420 KB/day` across all 3 zones (~`518 MB/year` storage).
- **Battery Life (Zone C LoRaWAN):** `~38.4 months` on a small Li-ion cell because it stays in micro-amp deep sleep most of the time.
- **BOM Cost:** `6,850 EGP` total for real physical hardware (listed item-by-item on the **Budgets & Evidence** tab).

---

### 3. Your 2.5-Minute Live Demo Script (Exact Clicks)

1. **Start on `Digital Twin` (`/`):**
   - Point to the 3 zones: *"Zone C is the remote solar field 2.5 km away on LoRaWAN, Zone A is our hero ESP32 battery/inverter room on Wi-Fi/MQTT, and Zone B is the village load meter on CoAP bridged via Node-RED."*
   - Point to the **Rubric Lens** toggle in the top bar and flip it ON for 3 seconds: *"Every panel is tagged directly with its Chapter 10 rubric criterion."* (Flip it back OFF so the screen stays clean.)
2. **Click `Hardware & Protection` (`04`):**
   - Hover over **`GPIO34`** and **`GPIO26`** on the schematic: *"All analog inputs sit on ADC1 so Wi-Fi doesn't break them. Here's our 100k/5.6k divider with TVS protection for the 48V battery, and PC817 optocoupler + 1N4007 flyback diodes on the relays."*
3. **Switch to your Wokwi Browser Tab (30 seconds):**
   - Show the live ESP32 circuit, glowing OLED screen, and live Serial JSON stream: *"Here is our real C++ firmware compiling and running on an ESP32 — zero `delay()`, 132 µs TinyML inference, and 48/48 C++ unit tests passing."*
4. **Click `Budgets & Evidence` (`05`) — top section only:**
   - Briefly show **Designed vs. Live-Measured Budgets** and the **EGP BOM**.
5. **Hand off to Partner 2:** *"Now [Partner 2] will show how our AI, MQTT security, and physics-based spoof detection protect this microgrid live."*

---

### 4. Top 7 Questions Dr. Sharif Might Ask YOU (2-Sentence Answers)

1. **"Why didn't you build it on a real physical breadboard?"**
   > "We built it as a Software-in-the-Loop (SIL) test bench—the exact same ESP32 C++ firmware runs on Wokwi with real pinouts and passes 48 native unit tests. Moving to a physical ESP32 board requires zero code changes, and SIL lets us safely inject overcurrent and thermal faults live."
2. **"Why did you put analog sensors on GPIO32–35?"**
   > "Because on the ESP32, ADC2 shares hardware with the Wi-Fi radio and stops working once Wi-Fi connects. Pins 32–35 are on ADC1, so readings stay valid while streaming over Wi-Fi."
3. **"Why do you need a flyback diode (`1N4007`) and optocoupler on the relay?"**
   > "A relay coil is an inductive load that generates a high reverse-voltage spike ($L \cdot di/dt$) when switched off, which would destroy the transistor or ESP32. The flyback diode safely circulates that current, and the PC817 optocoupler electrically isolates the 3.3 V MCU from the 12 V relay circuit."
4. **"What happens if the internet or MQTT broker goes down?"**
   > "All safety control runs locally on the ESP32—the cooling fan, overcurrent trip, and E-stop keep working with zero cloud dependency. Missed telemetry is stored in a local ring buffer and automatically backfilled when the broker reconnects."
5. **"Why did you use hysteresis (45 °C ON / 38 °C OFF) for the fan?"**
   > "Without a deadband, tiny sensor noise around a single threshold would make the fan switch ON and OFF rapidly, causing wear and electrical noise. Hysteresis guarantees clean, stable switching."
6. **"Why not use Wi-Fi for the remote solar field (Zone C)?"**
   > "Zone C is 2.5 km away and battery-powered—Wi-Fi doesn't reach that far and would drain a battery in days. LoRaWAN Class A with deep sleep sends compact 11-byte packets and gives over 3 years of battery life."
7. **"Why no `delay()` in your ESP32 loop?"**
   > "Because `delay()` blocks the CPU from checking the E-stop button, overcurrent limit, and watchdog timer. Non-blocking `millis()` scheduling keeps the controller responsive at all times."
