# SHAMS-Guard — Partner Quick-Start & Meeting Pack

Welcome! Everything you need to run the live app, open the hardware circuit, and study your half in **15 minutes** is right inside this folder.

---

## Step 1 — One-Click Launch (Everything Opens Automatically)
- **On Windows:** Double-click **`LAUNCH_WINDOWS.bat`**
- **On Linux / Mac:** Run `./LAUNCH_LINUX_MAC.sh`

*(First run takes ~1–2 minutes to install Python & Node packages; every run after that takes 3 seconds.)*

It automatically opens **3 browser tabs**:
1. **SHAMS-Guard Web App** (`http://127.0.0.1:5173`) — live microgrid digital twin, attacks, hardware schematic, AI metrics, and budgets.
2. **Wokwi ESP32 Hardware Simulation** — the virtual ESP32 board, sensors, relays, OLED, and C++ firmware. *(If it opens a blank project, follow the 3-step paste in `wokwi/README.md` — or ask your partner for the saved Wokwi share link and put it in `wokwi/WOKWI_LINK.txt`.)*
3. **Engineering Report (`report/SHAMS-Guard_Report.html`)** — press `Ctrl+P` → Save as PDF if you need a PDF copy.

---

## Step 2 — Pick Your Half & Read Your 10-Minute Guide

| Who | File to Read | What You Own in the Discussion |
|---|---|---|
| **Partner 1** | `report/PARTNER_1_HARDWARE_EDGE.md` | Overview (3 zones & Wi-Fi / CoAP / LoRaWAN), Hardware & Protection (`GPIO32–35` ADC1, divider, flyback diode, Wokwi ESP32), Offline Firmware (`millis()`, hysteresis, watchdog, ring buffer, 48/48 C++ tests), Budgets & BOM |
| **Partner 2** | `report/PARTNER_2_AI_SECURITY.md` | Packet Inspector (TLS 8883, Auth, ACLs, `seq` anti-replay, HMAC, signed OTA), TinyML Decision Tree (99.05% acc, 796 B Flash, 132 µs on ESP32, sim-to-real limit), **Stage 6 Climax** (catching a hacked meter via conservation of energy & auto-revoking it without cutting village power) |

Also included for deeper reference:
- `report/DEMO_CHEAT_SHEET.md` — Full 5-minute combined demo script & 15 Q&As.
- `report/ARCHITECTURE_DECISIONS.md` — 1-page summary of *why* we chose every technology.
- `report/SHAMS-Guard_Report.md` — Full Chapter 10 rubric report.

---

## Step 3 — Study With Your Own AI Agent (Fastest Way to Master Your Half)
Open **`PARTNER_HANDOFF/STUDY_WITH_AI_PROMPT.md`**, copy the prompt inside, and paste it into **ChatGPT, Claude, Gemini, or your coding agent** along with your partner guide file (`PARTNER_1_HARDWARE_EDGE.md` or `PARTNER_2_AI_SECURITY.md`). It will teach you your half step-by-step and quiz you like Dr. Muhammad Sharif until you're 100% confident.
