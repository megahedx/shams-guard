# SHAMS-Guard — Wokwi ESP32 Simulation (Zone A Hero Node)

Run the real ESP32 C++ firmware in your browser in **3 steps** (no physical hardware required):

## 3-Step Quick Start on wokwi.com
1. Open **[https://wokwi.com/projects/new/esp32](https://wokwi.com/projects/new/esp32)**.
2. Copy the contents of **`sketch.ino`** into the Wokwi `sketch.ino` tab, and copy **`diagram.json`** into the Wokwi `diagram.json` tab.
3. Add these 3 libraries in the Wokwi **Library Manager** tab:
   - `DHT sensor library`
   - `Adafruit SSD1306`
   - `Adafruit GFX Library`
   Then click the green **Play** button!

## Interactive Fault Tests During the Demo
- **Cooling Fan Hysteresis:** Click the NTC temperature sensor (`ntc_inv`) and drag temperature above **45 °C** → the cyan Fan PWM LED turns on and brightens toward 65 °C. Drag below **38 °C** → fan turns off.
- **Overheat Thermal Protection:** Drag `ntc_inv` above **75 °C** → FSM switches to `OVERHEAT`, Load Relay (`relay_load`) opens, buzzer sounds, TinyML prints `INVERTER_OVERHEAT`.
- **Overload Short-Circuit Trip:** Turn the Current Potentiometer (`pot_batt_i`) above 85% (`>105 A`) → Load Relay trips OPEN immediately (`OVERLOAD_TRIP`), buzzer sounds, TinyML prints `OVERLOAD_SHORT`. Turn current back down and type `R` in the Serial Monitor to reset.
- **Hardware E-Stop Interrupt:** Press the red **E-STOP** button (`GPIO14`) → instant ISR latch opens the Load Relay.
