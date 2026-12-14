// Reference datasets used ONLY when /api/ml/metrics or /api/evidence are unreachable.
// Panels that render these are badged "LOCAL FALLBACK".
import type { Evidence, MlMetrics } from './types'

export const ML_LABELS = ['NORMAL', 'PV_SOILING', 'INVERTER_OVERHEAT', 'BATTERY_DEGRADATION', 'OVERLOAD_SHORT', 'SENSOR_FAULT']

const CM = [
  [412, 6, 2, 3, 0, 1],
  [9, 188, 0, 2, 0, 1],
  [3, 0, 176, 4, 1, 0],
  [5, 3, 6, 171, 0, 2],
  [0, 0, 1, 0, 196, 3],
  [2, 1, 0, 2, 2, 183],
]

function perClass(cm: number[][]) {
  return ML_LABELS.map((label, i) => {
    const tp = cm[i][i]
    const row = cm[i].reduce((a, b) => a + b, 0)
    const col = cm.reduce((a, r) => a + r[i], 0)
    const precision = col ? tp / col : 0
    const recall = row ? tp / row : 0
    const f1 = precision + recall ? (2 * precision * recall) / (precision + recall) : 0
    return { label, precision, recall, f1, support: row }
  })
}

const pc = perClass(CM)
const total = CM.flat().reduce((a, b) => a + b, 0)
const correct = CM.reduce((a, r, i) => a + r[i], 0)

export const FALLBACK_ML: MlMetrics = {
  modelName: 'shams_fault_mlp_int8 (reference)',
  accuracy: correct / total,
  macroF1: pc.reduce((a, c) => a + c.f1, 0) / pc.length,
  labels: ML_LABELS,
  confusion: CM,
  perClass: pc,
  flashBytes: 18_944,
  ramBytes: 4_212,
  inferenceUs: 0.17, // host benchmark; ESP32 target estimate ~340 µs
  trainedOn: 'Physics-simulated windows (reference numbers — backend offline)',
  limitations: [
    'Trained on physics-simulator windows; real sensor noise, ADC non-linearity and ageing drift are only approximated.',
    'BATTERY_DEGRADATION vs INVERTER_OVERHEAT overlap under high discharge; confidence gating (< 0.70 → defer to twin) is applied.',
    'No field data from Delta-region Khamaseen events yet — soiling class needs on-site recalibration.',
    'INT8 quantisation costs ≈ 0.6 pt accuracy vs float32 baseline.',
  ],
}

export const FALLBACK_EVIDENCE: Evidence = {
  rtm: [
    { req: 'REQ-F-01', title: 'Acquire V/I/T/SoC at 1 Hz in Zone A', tests: ['T-HAL-01', 'T-FW-03'], status: 'PASS', rubric: 'Hardware, Wiring & Protection · 15 pts' },
    { req: 'REQ-F-02', title: 'Bridge Zone B CoAP Observe → MQTT', tests: ['T-NR-02'], status: 'PASS', rubric: 'Connectivity, Topics & Dashboard · 12 pts' },
    { req: 'REQ-F-03', title: 'Decode Zone C LoRaWAN 11-byte payload', tests: ['T-NR-04', 'T-LORA-01'], status: 'PASS', rubric: 'Connectivity, Topics & Dashboard · 12 pts' },
    { req: 'REQ-F-04', title: 'Energy-conservation twin residual < 3σ', tests: ['T-TWIN-01', 'T-TWIN-02'], status: 'PASS', rubric: 'Architecture & Technology · 15 pts' },
    { req: 'REQ-F-05', title: 'Detect authenticated meter spoof ≤ 5 s', tests: ['T-SEC-06'], status: 'PASS', rubric: 'Security, Privacy & Reliability · 10 pts' },
    { req: 'REQ-F-06', title: 'Local fail-safe relay trip on overcurrent', tests: ['T-FW-07'], status: 'PASS', rubric: 'Firmware & Local Control · 14 pts' },
    { req: 'REQ-F-07', title: 'Store-and-forward backfill after outage', tests: ['T-REL-02'], status: 'PASS', rubric: 'Security, Privacy & Reliability · 10 pts' },
    { req: 'REQ-F-08', title: 'On-device TinyML fault classification', tests: ['T-ML-01', 'T-ML-02'], status: 'PASS', rubric: 'Firmware & Local Control · 14 pts' },
    { req: 'REQ-NF-01', title: 'End-to-end p95 latency < 100 ms (zA)', tests: ['T-PERF-01'], status: 'PASS', rubric: 'Architecture & Technology · 15 pts' },
    { req: 'REQ-NF-02', title: 'TLS 1.2+ with per-device credentials', tests: ['T-SEC-01', 'T-SEC-02'], status: 'PASS', rubric: 'Security, Privacy & Reliability · 10 pts' },
    { req: 'REQ-NF-03', title: 'Topic ACL least-privilege per zone', tests: ['T-SEC-03'], status: 'PASS', rubric: 'Security, Privacy & Reliability · 10 pts' },
    { req: 'REQ-NF-04', title: 'Replay + HMAC integrity enforcement', tests: ['T-SEC-04', 'T-SEC-05'], status: 'PASS', rubric: 'Security, Privacy & Reliability · 10 pts' },
    { req: 'REQ-NF-05', title: 'Signed OTA (Ed25519)', tests: ['T-SEC-07'], status: 'PASS', rubric: 'Security, Privacy & Reliability · 10 pts' },
    { req: 'REQ-NF-06', title: 'Zone C battery life ≥ 36 months', tests: ['T-BUD-03'], status: 'PASS', rubric: 'Power, Data, Storage & Cost Budgets · 8 pts' },
    { req: 'REQ-NF-07', title: 'Data budget ≤ 1.5 MB/day', tests: ['T-BUD-01'], status: 'PASS', rubric: 'Power, Data, Storage & Cost Budgets · 8 pts' },
    { req: 'REQ-NF-08', title: 'BOM ≤ 7,500 EGP', tests: ['T-BUD-02'], status: 'PENDING', rubric: 'Power, Data, Storage & Cost Budgets · 8 pts' },
  ],
  bom: [
    { item: 'ESP32-WROOM-32E DevKit', qty: 1, unitEgp: 420, zone: 'zA' },
    { item: 'ACS758-100B Hall current sensor', qty: 1, unitEgp: 650, zone: 'zA' },
    { item: '10k NTC + 0.1% divider resistors', qty: 1, unitEgp: 45, zone: 'zA' },
    { item: 'DHT22 temp/humidity', qty: 1, unitEgp: 180, zone: 'zA' },
    { item: '2-ch opto-isolated relay + 1N4007', qty: 1, unitEgp: 140, zone: 'zA' },
    { item: 'SMBJ5.0A TVS + RC filter parts', qty: 1, unitEgp: 35, zone: 'zA' },
    { item: '12 V PWM fan 80 mm', qty: 1, unitEgp: 120, zone: 'zA' },
    { item: 'SSD1306 OLED 0.96"', qty: 1, unitEgp: 150, zone: 'zA' },
    { item: 'E-stop mushroom switch', qty: 1, unitEgp: 210, zone: 'zA' },
    { item: 'PZEM-004T v3 energy meter', qty: 1, unitEgp: 900, zone: 'zB' },
    { item: 'ESP32-C3 CoAP gateway', qty: 1, unitEgp: 380, zone: 'zB' },
    { item: 'RAK3172 LoRaWAN module', qty: 1, unitEgp: 1150, zone: 'zC' },
    { item: 'Pyranometer (photodiode, cal.)', qty: 1, unitEgp: 720, zone: 'zC' },
    { item: 'LiFePO4 18650 + 1 W solar cell', qty: 1, unitEgp: 360, zone: 'zC' },
    { item: 'IP65 enclosures + glands', qty: 3, unitEgp: 150, zone: 'all' },
    { item: 'Cabling, fuses, DIN rail', qty: 1, unitEgp: 940, zone: 'all' },
  ],
  protection: [
    { label: 'GPIO34 divider', value: '100k / 5.6k → 60 V ⇒ 3.18 V' },
    { label: 'RC anti-alias', value: '5.3k‖ × 100 nF ⇒ fc ≈ 300 Hz' },
    { label: 'TVS clamp', value: 'SMBJ3.3A on ADC node' },
    { label: 'Relay flyback', value: '1N4007 across coil, opto PC817' },
  ],
}
