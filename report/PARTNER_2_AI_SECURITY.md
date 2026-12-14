# SHAMS-Guard — Partner 2 Study & Demo Guide
## Your Role: **AI (TinyML), Cyber-Security, Physics Twin & Live Attack Demo**

*(Read this once — takes ~10 minutes. Assumes zero prior IoT lectures.)*

---

### 1. Your Part in 3 Simple Sentences
> "My part is the **AI brain and cyber-security** of SHAMS-Guard. First, we run a lightweight **TinyML model** directly on the ESP32 that classifies 6 real-world microgrid faults (like dust storms, overheating, or battery wear) at **99.05% accuracy** in under a millisecond. Second, we protect all communications with **6 layers of security**—and even if a hacker steals a real device's password and encryption keys to lie about power usage, our **Physics-Principle Anomaly Detector** catches them using conservation of energy and revokes their access automatically without cutting power to the village."

---

### 2. The 5 Concepts You Need to Know (Plain English)

#### A. How Messages Travel & Are Protected (`Packet Inspector` tab — Chapter 6 & 8)
Every sensor reading is sent as a JSON packet through **Mosquitto** (the MQTT broker) with 5 cryptographic/network gates:
1. **TLS (Port 8883):** Encrypts all traffic (plaintext port `1883` is closed so nobody can sniff packets).
2. **Authentication:** Anonymous connections are rejected (`CONNACK 0x87 Not Authorized`) — prevents Mirai-style default-password botnets.
3. **Per-Zone ACLs (Access Control Lists):** Each zone can ONLY talk to its own topics. A hacked solar sensor in Zone C **cannot** send a shutdown command to the battery inverter in Zone A (`PUBACK 0x87`).
4. **Monotonic Sequence Number (`seq`):** Every packet has a rising counter (`101, 102, 103...`). If a hacker records a valid packet and replays it later, the system rejects it (`DENY_REPLAY`).
5. **HMAC-SHA256 Signature + Signed OTA:** Every payload is cryptographically signed—flipping even 1 byte is rejected (`DENY_HMAC`), and unsigned firmware updates are rejected (`DENY_UNSIGNED_OTA`).

#### B. The TinyML AI Model (`Budgets & Evidence` tab — Chapter 7 & Faculty of AI!)
- **What model is it?** A compact **Decision Tree (depth 7)** trained in Python (`scikit-learn`) on **6,600** physics-simulated runs and tested on **2,100 held-out** runs (completely unseen parameter ranges, not a random split!).
- **6 Fault Classes:** `NORMAL`, `PV_SOILING` (khamaseen dust), `INVERTER_OVERHEAT`, `BATTERY_DEGRADATION`, `OVERLOAD_SHORT`, `SENSOR_FAULT`.
- **Real Metrics:** **99.05% accuracy**, **0.9905 Macro F1**, **~796 bytes Flash / 64 bytes RAM** (tiny enough to run directly on a microcontroller with zero cloud!), **0.17 µs** on host / **~132 µs** measured on the Wokwi ESP32.
- **Honest Limitation (professors LOVE honesty!):** It was trained on synthetic ODE physics data for single faults; real field deployment would require fine-tuning on real sensor logs (*sim-to-real gap*).

#### C. The Star of the Entire Show: Stage 6 Climax — Physics-Informed Spoof Detection *(Chapter 8)*
- **The Problem:** What if an insider **steals the real credentials AND HMAC key** of the Zone B smart meter (`zB_gw`)? Then **TLS, Auth, ACL, `seq`, and HMAC ALL PASS!** Cryptography alone CANNOT stop a lying authenticated device.
- **The Physics Law (Conservation of Energy):**
  $$P_{\text{pv}} + P_{\text{batt}} = P_{\text{load}} + P_{\text{loss}}$$
  Energy cannot vanish into thin air!
- **What Happens Live:** At night during load shedding (`21:40`, `P_pv = 0`), the hacked meter lies and reports **`0.90 kW`** to hide electricity theft / an illegal tap. Meanwhile, Zone A's ESP32 measures the battery actually draining **`3.60 kW`** (and the inverter heatsink heating up to match `3.60 kW`).
- **The Catch:** The energy residual is **`2.45 kW`**, way above our **`3σ = 0.45 kW`** noise threshold. To avoid false alarms from a single noisy reading, the twin waits for **3 consecutive samples (`1/3 → 2/3 → 3/3`)**, then:
  1. Raises a **CRITICAL `PHYSICS_VIOLATION_SPOOF`** alarm,
  2. **Auto-revokes** the hacked meter (`mosquitto_ctrl dynsec disableClient zB_gw`),
  3. Switches the system to the **physics-estimated load** so **village power stays ON** (no blackout!).
- **Your Mic-Drop Closing Line:**
  > *"Authentication proves **who** sent the message—not **whether it's true**. That's why cyber-physical IoT needs physics-informed AI."*

#### D. Broker Outage & Store-and-Forward (Reliability Demo)
When you toggle **Broker Outage** ON, MQTT fires a **Last Will & Testament (LWT)** marking the node `offline`, local cooling/safety keeps running, and the ESP32 buffers frames locally. Toggling it OFF flushes the buffered records back into the chart with zero data loss.

#### E. ISA-18.2 Alarms & Requirements Traceability
Alarms support **Acknowledge** and **Shelve** (real industrial control workflow), and every single requirement (`REQ-F-01`..`REQ-NF-08`) is verified by **39 automated Python tests + 48 C++ firmware tests (87/87 passing)**.

---

### 3. Your 2.5-Minute Live Demo Script (Exact Clicks)

1. **Click `Packet Inspector` (`02` — 20 seconds):**
   - Show live packets streaming in from `zA` (MQTT/TLS), `zB` (CoAP→MQTT), and `zC` (LoRaWAN→MQTT) with `HMAC ✓` and `ALLOW`.
2. **Click `Red-Team & Faults` (`03` — 90 seconds, YOUR MAIN MOMENT):**
   - Click **`Launch`** on **S3 Cross-zone ACL blackout**: *"Here a compromised Zone C solar node tries to shut off Zone A's main power relay — Mosquitto immediately blocks it with `DENY_ACL_0x87`."*
   - Click **`Launch`** on **S4 Packet replay**: *"Replaying a captured packet is rejected by our monotonic sequence counter (`DENY_REPLAY`)."*
   - Now point to **Stage 6 Climax** (top-left) — or open **Demo Director** in the top bar and click **"Run live climax"**:
     - Watch the amber **`CONFIRMING (1/3 → 2/3)`** dots cross the dashed **`3σ = 0.45 kW`** line, then turn crimson **`VIOLATION CONFIRMED · zB_gw REVOKED`** on sample 3!
     - Say your closing line: *"Every crypto check passed, but 2.45 kW vanished—and energy cannot vanish. The twin caught the spoof, revoked the hacked meter, and kept village power ON."*
3. **Click `Budgets & Evidence` (`05` — 30 seconds):**
   - Scroll to the **TinyML** panel: show **99.0% accuracy**, the **6×6 Confusion Matrix**, **0.8 KB Flash**, and mention the **Sim-to-Real Limitations** box honestly.
   - Scroll briefly past the **Requirements Traceability Matrix** (18 requirements, all PASS).

---

### 4. Top 7 Questions Dr. Sharif Might Ask YOU (2-Sentence Answers)

1. **"Why use a Decision Tree instead of a Deep Neural Network / LSTM on the ESP32?"**
   > "An ESP32 has tight Flash and RAM limits and needs deterministic sub-millisecond inference. A depth-7 decision tree compiles to pure C++ in just 796 bytes of Flash, runs in ~132 µs on the ESP32, achieves 99% accuracy on held-out scenarios, and is completely explainable."
2. **"Why isn't 'Spoofing' one of your TinyML classes?"**
   > "Because a smart attacker can craft spoofed readings that look statistically plausible to an ML classifier. Catching spoofing via a conservation-of-energy physics law ($P_{\text{pv}} + P_{\text{batt}} = P_{\text{load}} + P_{\text{loss}}$) cannot be fooled by plausible fake numbers."
3. **"How do you prevent false alarms from a single noisy sensor spike?"**
   > "Our physics detector requires **3 consecutive samples** exceeding the `3σ (0.45 kW)` threshold before confirming a violation and revoking the client."
4. **"If TLS is already enabled, why do you also use HMAC and sequence numbers?"**
   > "TLS protects data in transit on the wire, whereas per-message HMAC + monotonic sequence numbers provide end-to-end payload integrity and replay protection even across bridges like CoAP→Node-RED→MQTT."
5. **"What is MQTT LWT (Last Will and Testament) and where do you use it?"**
   > "LWT is a pre-registered message the broker automatically publishes if a device disconnects unexpectedly without saying goodbye. When our Zone A node drops offline, Mosquitto immediately publishes `offline` on `shams/zA/inv01/status` so the dashboard greys it out."
6. **"How does your system defend against Mirai-style IoT botnet attacks?"**
   > "Mirai exploits open default credentials and plaintext services. We disable anonymous access, enforce unique per-device credentials over TLS 8883, isolate every zone with strict Mosquitto ACLs, and reject unsigned OTA firmware."
7. **"What is the biggest limitation of your AI model?"**
   > "It was trained on domain-randomized physics simulation data rather than months of real field measurements, and currently targets single-fault regimes. In real deployment, we would collect field data to calibrate for the sim-to-real gap and handle simultaneous multi-faults."
