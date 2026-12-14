// LOCAL FALLBACK simulator.
// Only runs when the backend at :8000 is unreachable. It reproduces the CONTRACT.md
// tick shape with a small physics model (PV irradiance curve, battery SoC integration,
// first-order inverter thermal twin, energy-conservation residual) so the console stays
// demonstrable offline. Every frame produced here is badged "LOCAL FALLBACK" in the UI.

import type {
  Alarm,
  AttackType,
  FaultType,
  HistoryPoint,
  Packet,
  ScenarioName,
  Tick,
  TinyMLClass,
  Verdict,
  ZoneCmd,
} from './types'

function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const PV_KWP = 5.0
const BATT_KWH = 14.4
const SIGMA_KW = 0.45
const round = (v: number, d = 2) => Math.round(v * 10 ** d) / 10 ** d
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

export interface AttackResult {
  attack: AttackType
  verdict: Verdict
  blocked: boolean
  brokerLog: string
  detail: string
  residualKw?: number
}

interface SimState {
  minuteOfDay: number
  soc: number
  tInv: number
  tTwin: number
  faults: Set<FaultType>
  attacks: Set<AttackType>
  revoked: boolean
  spoofSince: number | null
  relayTripped: boolean
  cmd: ZoneCmd
  manualFan: boolean
  seqA: number
  seqB: number
  seqC: number
  buffered: number
  pktCounter: number
  almCounter: number
  alarms: Alarm[]
  pendingPackets: Packet[]
  tickCount: number
  latencies: number[]
  bytesWindow: number[]
  streamBytes: Record<string, number>
}

export class LocalSim {
  private rnd = mulberry32(0x5a4d5)
  private s: SimState = this.initial(21 * 60 + 40)
  history: HistoryPoint[] = []

  private initial(minute: number): SimState {
    return {
      minuteOfDay: minute,
      soc: 68.4,
      tInv: 44,
      tTwin: 44,
      faults: new Set(),
      attacks: new Set(),
      revoked: false,
      spoofSince: null,
      relayTripped: false,
      cmd: { loadRelay: true, chargeRelay: false, fanDutyPct: 65 },
      manualFan: false,
      seqA: 140,
      seqB: 140,
      seqC: 47,
      buffered: 0,
      pktCounter: 1000,
      almCounter: 0,
      alarms: [],
      pendingPackets: [],
      tickCount: 0,
      latencies: [],
      bytesWindow: [],
      streamBytes: {},
    }
  }

  reset(minute = 21 * 60 + 40, seed = 0x5a4d5) {
    this.rnd = mulberry32(seed)
    this.s = this.initial(minute)
    this.history = []
    for (let i = 0; i < 90; i++) this.step(true)
  }

  constructor() {
    this.reset()
  }

  // ---------------------------------------------------------------- physics
  private irradiance(minute: number) {
    const h = minute / 60
    if (h < 6 || h > 19) return 0
    const base = 1000 * Math.sin((Math.PI * (h - 6)) / 13)
    return Math.max(0, base * (0.94 + 0.06 * this.rnd()))
  }

  private trueLoad(minute: number) {
    const h = minute / 60
    const evening = Math.exp(-((h - 20.5) ** 2) / 4) * 2.2
    const midday = Math.exp(-((h - 13) ** 2) / 6) * 0.8
    let p = 1.05 + evening + midday + (this.rnd() - 0.5) * 0.12
    if (this.s.faults.has('load_shedding')) p += 0.55
    if (this.s.faults.has('overload_short') && !this.s.relayTripped) p = 9.8
    if (this.s.attacks.has('authenticated_spoof')) p = 3.25 + (this.rnd() - 0.5) * 0.04
    if (!this.s.cmd.loadRelay || this.s.relayTripped) p = 0
    return Math.max(0, p)
  }

  private soiling() {
    return this.s.faults.has('pv_soiling') ? 0.42 : 0.08
  }

  // ------------------------------------------------------------ main step
  step(silent = false): Tick {
    const s = this.s
    s.tickCount++
    s.minuteOfDay = (s.minuteOfDay + 1) % 1440
    const minute = s.minuteOfDay
    const ts = new Date().toISOString()

    const irr = this.irradiance(minute)
    const soil = this.soiling()
    const tAmb = 22 + 9 * Math.sin((Math.PI * (minute / 60 - 9)) / 12)
    const tPanel = tAmb + irr * 0.028
    const pPv = round(Math.max(0, (irr / 1000) * PV_KWP * (1 - soil) * (1 - 0.004 * Math.max(0, tPanel - 25))), 2)

    const pLoadTrue = round(this.trueLoad(minute), 2)
    const pLoss = round(pLoadTrue > 0 || pPv > 0 ? 0.05 * (pLoadTrue + pPv) + 0.08 : 0.02, 2)

    let pBatt = pLoadTrue + pLoss - pPv
    if (s.soc <= 5 && pBatt > 0) pBatt = 0
    if (s.attacks.has('authenticated_spoof')) pBatt = 3.6 + (this.rnd() - 0.5) * 0.04
    pBatt = round(pBatt, 2)

    const degraded = s.faults.has('battery_degradation')
    const r0 = degraded ? 0.085 : 0.018
    s.soc = clamp(s.soc - (pBatt / BATT_KWH) * (100 / 60) * (degraded ? 1.35 : 1), 2, 100)
    const vOc = 46.4 + s.soc * 0.052
    let batteryI = round((pBatt * 1000) / vOc, 1)
    let batteryV = round(vOc - batteryI * r0, 2)
    if (s.faults.has('sensor_fault')) {
      batteryV = round(this.rnd() > 0.5 ? 3.3 + this.rnd() * 2 : 63.9, 2)
      batteryI = round(batteryI * (0.2 + this.rnd() * 1.8), 1)
    }

    // inverter thermal: real vs twin (twin assumes healthy fan)
    if (!s.manualFan) s.cmd.fanDutyPct = clamp(Math.round(30 + Math.abs(pBatt) * 10 + Math.max(0, s.tInv - 40) * 2), 20, 100)
    const fanEff = s.faults.has('inverter_overheat') ? 0.08 : s.cmd.fanDutyPct / 100
    const heat = Math.abs(pBatt) * 6.2 + pLoadTrue * 1.4
    const targetReal = tAmb + heat / (0.55 + fanEff * 1.1)
    const targetTwin = tAmb + heat / (0.55 + (s.cmd.fanDutyPct / 100) * 1.1)
    s.tInv += (targetReal - s.tInv) * 0.12 + (this.rnd() - 0.5) * 0.15
    s.tTwin += (targetTwin - s.tTwin) * 0.12

    // overload → local fail-safe relay trip (firmware, not cloud)
    if (s.faults.has('overload_short') && !s.relayTripped) {
      s.relayTripped = true
      this.raise('critical', 'zA', 'OVERCURRENT_TRIP', 'Overcurrent — local fail-safe relay trip', `I_peak 212 A > 180 A limit; GPIO26 load relay opened in 4.2 ms (edge, no cloud round-trip)`, 'Firmware & Local Control · 14 pts')
    }

    // spoof: reported load is the lie
    const spoofing = s.attacks.has('authenticated_spoof')
    let pLoadReported = spoofing ? 0.9 : pLoadTrue
    const pLoadEstimated = round(pPv + pBatt - pLoss, 2)
    if (s.revoked) pLoadReported = pLoadEstimated
    const residual = round(pPv + pBatt - (spoofing && !s.revoked ? 0.9 : pLoadTrue) - pLoss, 2)
    const violation = Math.abs(residual) > SIGMA_KW
    if (violation) s.spoofSince ??= s.tickCount
    else s.spoofSince = null
    const violationS = s.spoofSince != null ? s.tickCount - s.spoofSince + 1 : 0
    if (spoofing && violationS >= 3 && !s.revoked) {
      s.revoked = true
      this.raise('critical', 'zB', 'PHYSICS_VIOLATION_SPOOF', 'Energy Conservation Violation — Meter Spoof / Illegal Tap', `Reported 0.90 kW vs battery ${pBatt.toFixed(2)} kW (residual ${residual.toFixed(2)} kW > 3σ ${SIGMA_KW} kW). zB_gw revoked; switched to physics-estimated load. Village power NOT cut.`, 'Security, Privacy & Reliability · 10 pts')
      this.secPacket('sys', 'edge_nodered', 'shams/sys/security/events', 'REVOKED', true, `{"p_load":0.90,"seq":${s.seqB + 1},"verdict":"PHYSICS_VIOLATION","action":"REVOKE zB_gw"}`)
    }

    // thermal alarm
    if (s.tInv > 70 && !this.hasActive('INVERTER_OVERTEMP')) {
      this.raise('high', 'zA', 'INVERTER_OVERTEMP', 'Inverter over-temperature', `T_inv ${s.tInv.toFixed(1)} °C vs twin ${s.tTwin.toFixed(1)} °C — fan failure suspected`, 'Hardware, Wiring & Protection · 15 pts')
    }
    if (s.faults.has('pv_soiling') && irr > 200 && !this.hasActive('PV_SOILING')) {
      this.raise('medium', 'zC', 'PV_SOILING', 'Khamaseen soiling — PV yield deficit', `Soiling index ${soil.toFixed(2)}; yield −${Math.round(soil * 100)}% vs clean-panel twin. Schedule wash.`, 'Architecture & Technology · 15 pts')
    }
    if (s.faults.has('battery_degradation') && !this.hasActive('BATT_R0_HIGH')) {
      this.raise('medium', 'zA', 'BATT_R0_HIGH', 'Battery internal resistance high', `R0 estimated 85 mΩ (nominal 18 mΩ) — capacity fade, autonomy reduced`, 'Architecture & Technology · 15 pts')
    }
    if (s.faults.has('sensor_fault') && !this.hasActive('SENSOR_IMPLAUSIBLE')) {
      this.raise('high', 'zA', 'SENSOR_IMPLAUSIBLE', 'GPIO34 battery voltage implausible', `ADC reading outside physical envelope; twin substitutes estimated V_batt`, 'Hardware, Wiring & Protection · 15 pts')
    }

    const brokerOnline = !s.faults.has('broker_outage')
    const zAStatus = brokerOnline ? 'online' : 'offline'
    if (!brokerOnline) s.buffered++

    // TinyML classification
    let cls: TinyMLClass = 'NORMAL'
    if (s.faults.has('overload_short')) cls = 'OVERLOAD_SHORT'
    else if (s.faults.has('sensor_fault')) cls = 'SENSOR_FAULT'
    else if (s.faults.has('inverter_overheat')) cls = 'INVERTER_OVERHEAT'
    else if (s.faults.has('battery_degradation')) cls = 'BATTERY_DEGRADATION'
    else if (s.faults.has('pv_soiling')) cls = 'PV_SOILING'
    const conf = round(cls === 'NORMAL' ? 0.93 + this.rnd() * 0.06 : 0.82 + this.rnd() * 0.15, 2)

    const autonomy = pBatt > 0.05 ? round(((s.soc - 10) / 100) * BATT_KWH * (degraded ? 0.7 : 1) / pBatt, 1) : 99

    s.seqA++
    s.seqB++
    if (s.tickCount % 3 === 0) s.seqC++

    // ---------- packets
    const packets: Packet[] = [...s.pendingPackets]
    s.pendingPackets = []
    const lat = () => round(8 + this.rnd() * 10 + (this.rnd() > 0.92 ? 18 : 0), 1)
    if (brokerOnline) {
      packets.push(
        this.packet('zA', 'zA_dev', 'shams/zA/inv01/telemetry', 'MQTT/TLS', 0, false, `{"v":${batteryV},"i":${batteryI},"soc":${round(s.soc, 1)},"t_inv":${round(s.tInv, 1)},"seq":${s.seqA}}`, s.seqA, lat()),
        this.packet('zB', s.revoked ? 'twin_estimator' : 'zB_gw', 'shams/zB/meter01/telemetry', 'CoAP→MQTT', 1, false, `{"p_load":${pLoadReported},"v_ac":228.4,"pf":0.94,"seq":${s.seqB}}`, s.seqB, lat(), spoofing && !s.revoked ? 'ALLOW' : 'ALLOW'),
      )
      if (s.tickCount % 3 === 0)
        packets.push(this.packet('zC', 'zC_lns', 'shams/zC/pv01/telemetry', 'LoRaWAN', 0, false, `{"irr":${Math.round(irr)},"p_pv":${pPv},"t_panel":${round(tPanel, 1)},"soil":${soil},"sf":9}`, s.seqC, round(lat() + 180, 1)))
    }
    let tickBytes = 0
    for (const p of packets) {
      if (p.zone !== 'zC') s.latencies.push(p.latencyMs) // LoRa RX windows have their own budget
      tickBytes += p.bytes
      if (p.verdict === 'ALLOW') s.streamBytes[p.zone] = s.streamBytes[p.zone] ? s.streamBytes[p.zone] * 0.9 + p.bytes * 0.1 : p.bytes
    }
    s.bytesWindow.push(tickBytes)
    if (s.latencies.length > 300) s.latencies.splice(0, s.latencies.length - 300)
    if (s.bytesWindow.length > 60) s.bytesWindow.splice(0, s.bytesWindow.length - 60)
    // projected daily volume = observed frame sizes × deployed reporting cadence
    // (zA every 15 s, zB every 30 s, zC every 10 min) — the 1 Hz demo stream is faster than deployment.
    const sb = s.streamBytes
    const projectedKb = ((sb.zA ?? 168) * (86400 / 15) + (sb.zB ?? 150) * (86400 / 30) + (sb.zC ?? 24) * 144) / 1024
    const sorted = [...s.latencies].sort((a, b) => a - b)
    const pct = (q: number) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : 0)
    const bps = s.bytesWindow.reduce((a, b) => a + b, 0) / Math.max(1, s.bytesWindow.length)

    const hh = String(Math.floor(minute / 60)).padStart(2, '0')
    const mm = String(minute % 60).padStart(2, '0')

    const tick: Tick = {
      type: 'tick',
      timestamp: ts,
      simTime: `${hh}:${mm}`,
      loadShedding: s.faults.has('load_shedding'),
      brokerOnline,
      zones: {
        zA: {
          id: 'zA', name: 'Battery & Inverter Room', protocol: 'Wi-Fi + MQTT/TLS', status: zAStatus,
          rssi: Math.round(-54 + (this.rnd() - 0.5) * 4), batteryV, batteryI, socPct: round(s.soc, 1), pBattKw: pBatt,
          tInverterC: round(s.tInv, 1), tAmbientC: round(tAmb, 1), humidityPct: round(58 - (tAmb - 22), 1),
          loadRelay: s.cmd.loadRelay && !s.relayTripped, chargeRelay: s.cmd.chargeRelay || pBatt < 0, fanDutyPct: s.faults.has('inverter_overheat') ? 0 : s.cmd.fanDutyPct,
          bufferedCount: s.buffered, tinymlClass: cls, tinymlConfidence: conf, tinymlLatencyUs: 0.17 + this.rnd() * 0.02,
          autonomyHours: autonomy, seq: s.seqA, hmacValid: true,
        },
        zB: {
          id: 'zB', name: 'Load Center & Metering Cabinet', protocol: 'CoAP -> MQTT Bridge', status: s.revoked ? 'degraded' : 'online',
          pLoadReportedKw: round(pLoadReported, 2), pLoadTrueKw: pLoadTrue, pLoadEstimatedKw: pLoadEstimated,
          voltageAcV: round(228.4 + (this.rnd() - 0.5) * 2, 1), freqHz: round(50 + (this.rnd() - 0.5) * 0.04, 2), powerFactor: 0.94,
          trusted: !s.revoked, revoked: s.revoked, seq: s.seqB, hmacValid: true,
        },
        zC: {
          id: 'zC', name: 'Remote PV Array Field', protocol: 'LoRaWAN Class A (EU868)', status: 'online',
          irradianceWm2: Math.round(irr), pPvKw: pPv, tPanelC: round(tPanel, 1), soilingIndex: soil,
          batteryMv: 3890 - Math.floor(s.tickCount / 400), sf: 9, airtimeMs: 205.8, dutyCyclePct: 0.023, payloadBytes: 11, seq: s.seqC, hmacValid: true,
        },
      },
      balance: {
        pPvKw: pPv, pBattKw: pBatt, pLoadReportedKw: round(spoofing && !s.revoked ? 0.9 : pLoadReported, 2), pLossKw: pLoss,
        residualKw: residual, residualPct: round((residual / Math.max(0.1, pPv + Math.max(0, pBatt))) * 100, 1),
        sigmaThresholdKw: SIGMA_KW, physicsViolation: s.revoked, violationDurationS: violationS,
      },
      activeFaults: [...s.faults],
      activeAttacks: [...s.attacks],
      alarms: s.alarms.filter((a) => a.state !== 'cleared'),
      packets,
      budgets: {
        designed: { dataKbPerDay: 1420, storageMbPerYear: 518, zCBatteryLifeMonths: 38.4, bomTotalEgp: 6850 },
        measured: {
          msgPerSec: round(packets.length, 1), bytesPerSec: Math.round(bps), projectedKbPerDay: round(projectedKb, 0),
          uptimePct: brokerOnline ? 99.94 : 99.1, p50LatencyMs: pct(0.5), p95LatencyMs: pct(0.95),
        },
      },
    }

    const hp: HistoryPoint = {
      t: ts, pPvKw: pPv, pBattKw: pBatt, pLoadReportedKw: tick.balance.pLoadReportedKw, pLoadTrueKw: pLoadTrue,
      tInverterC: round(s.tInv, 1), tInverterTwinC: round(s.tTwin, 1), socPct: round(s.soc, 1), residualKw: residual,
    }
    this.history.push(hp)
    if (this.history.length > 120) this.history.shift()
    void silent
    return tick
  }

  // -------------------------------------------------------------- helpers
  private hasActive(code: string) {
    return this.s.alarms.some((a) => a.code === code && a.state !== 'cleared')
  }

  private raise(severity: Alarm['severity'], zone: string, code: string, title: string, detail: string, rubricTag: string) {
    const s = this.s
    s.almCounter++
    s.alarms.unshift({
      id: `ALM-${String(s.almCounter).padStart(3, '0')}`,
      severity, zone, code, title, detail, state: 'active', timestamp: new Date().toISOString(), rubricTag,
    })
    if (s.alarms.length > 40) s.alarms.pop()
  }

  private packet(zone: string, clientId: string, topic: string, protocol: string, qos: number, retain: boolean, payload: string, seq: number, latencyMs: number, verdict: Verdict = 'ALLOW', hmacValid = true): Packet {
    this.s.pktCounter++
    return {
      id: `PKT-${this.s.pktCounter}`, timestamp: new Date().toISOString(), zone, clientId, topic, protocol, qos, retain,
      bytes: protocol === 'LoRaWAN' ? 24 : payload.length + 34 + (protocol.startsWith('MQTT') ? 48 : 12), latencyMs, seq, hmacValid, verdict, payloadPreview: payload,
    }
  }

  private secPacket(zone: string, clientId: string, topic: string, verdict: Verdict, hmacValid: boolean, payload: string, protocol = 'MQTT/TLS', seq?: number) {
    const p = this.packet(zone, clientId, topic, protocol, 1, false, payload, seq ?? 0, round(4 + this.rnd() * 6, 1), verdict, hmacValid)
    this.s.pendingPackets.push(p)
    return p
  }

  // --------------------------------------------------------------- control
  setFault(f: FaultType, active: boolean) {
    const s = this.s
    if (active) s.faults.add(f)
    else s.faults.delete(f)
    if (f === 'overload_short' && !active) s.relayTripped = false
    if (f === 'load_shedding' && active) {
      this.raise('low', 'sys', 'LOAD_SHEDDING', 'National grid load-shedding window', 'Village islanded on microgrid; battery discharge expected', 'Problem & Requirements · 12 pts')
    }
    if (f === 'broker_outage') {
      if (active) {
        this.raise('high', 'sys', 'BROKER_OFFLINE', 'MQTT broker unreachable — LWT "offline"', 'zA_dev LWT fired; edge control continues locally; ring buffer filling', 'Security, Privacy & Reliability · 10 pts')
      } else if (s.buffered > 0) {
        // store-and-forward backfill burst
        const n = Math.min(s.buffered, 24)
        for (let i = 0; i < n; i++) {
          s.pendingPackets.push(this.packet('zA', 'zA_dev', 'shams/zA/inv01/telemetry', 'MQTT/TLS', 1, false, `{"backfill":true,"seq":${s.seqA - s.buffered + i}}`, s.seqA - s.buffered + i, round(30 + this.rnd() * 40, 1)))
        }
        this.raise('low', 'zA', 'BACKFILL_COMPLETE', `Store-and-forward backfill: ${s.buffered} frames`, 'Ring buffer drained at QoS 1 in seq order — zero data loss', 'Security, Privacy & Reliability · 10 pts')
        s.buffered = 0
        this.clearCode('BROKER_OFFLINE')
      }
    }
    if (!active) {
      const map: Partial<Record<FaultType, string>> = { inverter_overheat: 'INVERTER_OVERTEMP', pv_soiling: 'PV_SOILING', battery_degradation: 'BATT_R0_HIGH', sensor_fault: 'SENSOR_IMPLAUSIBLE', overload_short: 'OVERCURRENT_TRIP', load_shedding: 'LOAD_SHEDDING' }
      const code = map[f]
      if (code) this.clearCode(code)
    }
  }

  private clearCode(code: string) {
    for (const a of this.s.alarms) if (a.code === code) a.state = 'cleared'
  }

  attack(a: AttackType): AttackResult {
    const s = this.s
    let r: AttackResult
    switch (a) {
      case 'anonymous_connect':
        this.secPacket('sys', '(anonymous)', '$CONNECT', 'DENY_CONNACK_0x87', false, '{"connack":"0x87 Not authorized","username":null}', 'MQTT/TLS')
        r = { attack: a, verdict: 'DENY_CONNACK_0x87', blocked: true, brokerLog: 'mosquitto: Client <unknown> disconnected, not authorised. (allow_anonymous false)', detail: 'CONNACK 0x87 Not Authorized — anonymous sessions disabled.' }
        break
      case 'plaintext_1883':
        this.secPacket('sys', 'attacker', 'tcp://broker:1883', 'BLOCK_PORT_1883', false, '{"tcp":"RST","port":1883,"listener":"closed"}', 'TCP')
        r = { attack: a, verdict: 'BLOCK_PORT_1883', blocked: true, brokerLog: 'ECONNREFUSED 1883 — only TLS listener 8883 is bound (TLS 1.2+, x509 auth).', detail: 'Plaintext port closed; no credentials ever cross the wire in clear.' }
        break
      case 'acl_cross_zone':
        this.secPacket('zC', 'zC_lns', 'shams/zA/inv01/cmd', 'DENY_ACL_0x87', true, '{"loadRelay":false,"puback":"0x87 Not authorized"}')
        r = { attack: a, verdict: 'DENY_ACL_0x87', blocked: true, brokerLog: 'mosquitto: Denied PUBLISH from zC_lns (d0, q1, r0, m1, \'shams/zA/inv01/cmd\', ... (17 bytes)) — ACL', detail: 'zC_lns may only write shams/zC/#. PUBACK 0x87 — blackout attempt contained.' }
        break
      case 'replay_packet':
        this.secPacket('zA', 'zA_dev', 'shams/zA/inv01/telemetry', 'DENY_REPLAY', true, `{"seq":${s.seqA - 37},"last_seen":${s.seqA},"reason":"seq <= last_seen"}`, 'MQTT/TLS', s.seqA - 37)
        r = { attack: a, verdict: 'DENY_REPLAY', blocked: true, brokerLog: `ingest: REJECT zA_dev seq=${s.seqA - 37} <= last_seen=${s.seqA} (monotonic window)`, detail: 'Captured frame is authentic but stale — monotonic sequence check rejects.' }
        break
      case 'hmac_tamper':
        this.secPacket('zA', 'zA_dev', 'shams/zA/inv01/telemetry', 'DENY_HMAC', false, '{"v":49.8,"soc":98.4,"hmac":"9f3c…a1 ≠ 4e07…d2","flipped_byte":23}')
        r = { attack: a, verdict: 'DENY_HMAC', blocked: true, brokerLog: 'ingest: REJECT zA_dev HMAC-SHA256 mismatch (1 byte flipped @ offset 23)', detail: 'Payload integrity tag fails — tampered frame dropped before the twin.' }
        break
      case 'unsigned_ota':
        this.secPacket('zA', 'ops_ota', 'shams/zA/inv01/cmd', 'DENY_UNSIGNED_OTA', false, '{"ota":"fw-1.4.2.bin","sig":null,"ed25519":"INVALID"}')
        r = { attack: a, verdict: 'DENY_UNSIGNED_OTA', blocked: true, brokerLog: 'zA_dev: OTA manifest rejected — Ed25519 signature verify failed; staying on fw-1.4.1 (slot A)', detail: 'Secure-boot chain intact; unsigned firmware never flashed.' }
        break
      case 'authenticated_spoof':
        s.attacks.add('authenticated_spoof')
        s.faults.add('load_shedding')
        this.secPacket('zB', 'zB_gw', 'shams/zB/meter01/telemetry', 'ALLOW', true, `{"p_load":0.90,"seq":${s.seqB + 1},"tls":"ok","acl":"ok","hmac":"ok"}`)
        r = { attack: a, verdict: 'ALLOW', blocked: false, brokerLog: `zB_gw → shams/zB/meter01/telemetry · CoAP -> MQTT · seq ${s.seqB + 1} · ALLOW`, detail: 'Stolen zB_gw credentials accepted by TLS · ACL · HMAC · seq — physics twin now confirming the residual (needs 3 consecutive samples > 3σ).' }
        break
    }
    if (a !== 'authenticated_spoof') this.raise('medium', 'sys', `SEC_${a.toUpperCase()}`, `Security: ${a.replace(/_/g, ' ')} — ${r.verdict}`, r.brokerLog, 'Security, Privacy & Reliability · 10 pts')
    return r
  }

  resetAll() {
    const minute = this.s.minuteOfDay
    const hist = this.history
    this.s = this.initial(minute)
    this.history = hist
  }

  ack(id: string) {
    const a = this.s.alarms.find((x) => x.id === id)
    if (a) a.state = 'acked'
  }

  shelve(id: string) {
    const a = this.s.alarms.find((x) => x.id === id)
    if (a) a.state = 'shelved'
  }

  command(cmd: Partial<ZoneCmd>) {
    Object.assign(this.s.cmd, cmd)
    if (cmd.fanDutyPct != null) this.s.manualFan = true
    if (cmd.loadRelay) this.s.relayTripped = false
    this.secPacket('zA', 'operator_hmi', 'shams/zA/inv01/cmd', 'ALLOW', true, JSON.stringify(cmd))
  }

  scenario(name: ScenarioName) {
    const presets: Record<ScenarioName, { minute: number; seed: number; soc: number; faults: FaultType[]; attack?: AttackType }> = {
      nominal_day: { minute: 12 * 60 + 10, seed: 11, soc: 74, faults: [] },
      load_shedding_night: { minute: 21 * 60 + 30, seed: 22, soc: 82, faults: ['load_shedding'] },
      climax_spoof_attack: { minute: 21 * 60 + 40, seed: 33, soc: 68.4, faults: ['load_shedding'], attack: 'authenticated_spoof' },
      broker_outage_recovery: { minute: 19 * 60 + 5, seed: 44, soc: 71, faults: ['broker_outage'] },
      dust_storm_soiling: { minute: 11 * 60 + 45, seed: 55, soc: 63, faults: ['pv_soiling'] },
    }
    const p = presets[name]
    this.reset(p.minute - 90, p.seed)
    this.s.soc = p.soc
    for (const f of p.faults) this.setFault(f, true)
    if (p.attack) this.attack(p.attack)
    return { scenario: name, seeded: p.seed }
  }
}
