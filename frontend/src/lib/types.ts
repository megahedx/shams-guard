// Typed mirror of CONTRACT.md §2 — WebSocket `tick` frames and REST payloads.

export type ZoneId = 'zA' | 'zB' | 'zC'
export type NodeStatus = 'online' | 'offline' | 'degraded' | string

export type TinyMLClass =
  | 'NORMAL'
  | 'PV_SOILING'
  | 'INVERTER_OVERHEAT'
  | 'BATTERY_DEGRADATION'
  | 'OVERLOAD_SHORT'
  | 'SENSOR_FAULT'
  | string

export interface ZoneA {
  id: 'zA'
  name: string
  protocol: string
  status: NodeStatus
  rssi: number
  batteryV: number
  batteryI: number
  socPct: number
  pBattKw: number
  tInverterC: number
  tAmbientC: number
  humidityPct: number
  loadRelay: boolean
  chargeRelay: boolean
  fanDutyPct: number
  bufferedCount: number
  tinymlClass: TinyMLClass
  tinymlConfidence: number
  tinymlLatencyUs: number
  autonomyHours: number
  seq: number
  hmacValid: boolean
}

export interface ZoneB {
  id: 'zB'
  name: string
  protocol: string
  status: NodeStatus
  pLoadReportedKw: number
  pLoadTrueKw: number
  pLoadEstimatedKw: number
  voltageAcV: number
  freqHz: number
  powerFactor: number
  trusted: boolean
  revoked: boolean
  seq: number
  hmacValid: boolean
}

export interface ZoneC {
  id: 'zC'
  name: string
  protocol: string
  status: NodeStatus
  irradianceWm2: number
  pPvKw: number
  tPanelC: number
  soilingIndex: number
  batteryMv: number
  sf: number
  airtimeMs: number
  dutyCyclePct: number
  payloadBytes: number
  seq: number
  hmacValid: boolean
}

export interface Balance {
  pPvKw: number
  pBattKw: number
  pLoadReportedKw: number
  pLossKw: number
  residualKw: number
  residualPct: number
  sigmaThresholdKw: number
  physicsViolation: boolean
  violationDurationS: number
}

export type Severity = 'critical' | 'high' | 'medium' | 'low' | 'warning' | 'info' | string
export type AlarmState = 'active' | 'acked' | 'acknowledged' | 'shelved' | 'cleared' | string

export interface Alarm {
  id: string
  severity: Severity
  zone: ZoneId | 'sys' | string
  code: string
  title: string
  detail: string
  state: AlarmState
  timestamp: string
  rubricTag?: string
}

export type Verdict = 'ALLOW' | 'DENY' | 'REPLAY' | 'HMAC_FAIL' | 'SPOOF' | string

export interface Packet {
  id: string
  timestamp: string
  zone: ZoneId | 'sys' | string
  clientId: string
  topic: string
  protocol: string
  qos: number
  retain: boolean
  bytes: number
  latencyMs: number
  seq: number
  hmacValid: boolean
  verdict: Verdict
  payloadPreview: string
}

export interface Budgets {
  designed: {
    dataKbPerDay: number
    storageMbPerYear: number
    zCBatteryLifeMonths: number
    bomTotalEgp: number
  }
  measured: {
    msgPerSec: number
    bytesPerSec: number
    projectedKbPerDay: number
    uptimePct: number
    p50LatencyMs: number
    p95LatencyMs: number
  }
}

export interface Tick {
  type: 'tick' | string
  timestamp: string
  simTime: string
  loadShedding: boolean
  brokerOnline: boolean
  zones: { zA: ZoneA; zB: ZoneB; zC: ZoneC }
  balance: Balance
  activeFaults: string[]
  activeAttacks: string[]
  alarms: Alarm[]
  packets: Packet[]
  budgets: Budgets
}

export interface HistoryPoint {
  t: string
  pPvKw: number
  pBattKw: number
  pLoadReportedKw: number
  pLoadTrueKw: number
  tInverterC: number
  tInverterTwinC: number
  socPct: number
  residualKw: number
}

export const FAULTS = [
  'load_shedding',
  'pv_soiling',
  'inverter_overheat',
  'battery_degradation',
  'overload_short',
  'broker_outage',
  'sensor_fault',
] as const
export type FaultType = (typeof FAULTS)[number]

export const ATTACKS = [
  'anonymous_connect',
  'plaintext_1883',
  'acl_cross_zone',
  'replay_packet',
  'hmac_tamper',
  'unsigned_ota',
  'authenticated_spoof',
] as const
export type AttackType = (typeof ATTACKS)[number]

export const SCENARIOS = [
  'nominal_day',
  'load_shedding_night',
  'climax_spoof_attack',
  'broker_outage_recovery',
  'dust_storm_soiling',
] as const
export type ScenarioName = (typeof SCENARIOS)[number]

export interface ZoneCmd {
  loadRelay: boolean
  chargeRelay: boolean
  fanDutyPct: number
}

// ---- Normalised (defensive) shapes for /api/ml/metrics and /api/evidence ----

export interface ClassMetric {
  label: string
  precision: number
  recall: number
  f1: number
  support: number
}

export interface MlMetrics {
  modelName: string
  accuracy: number
  macroF1: number
  labels: string[]
  confusion: number[][]
  perClass: ClassMetric[]
  flashBytes: number
  ramBytes: number
  inferenceUs: number
  limitations: string[]
  trainedOn?: string
}

export interface RtmRow {
  req: string
  title: string
  tests: string[]
  status: 'PASS' | 'FAIL' | 'PENDING' | string
  lastRun?: string
  rubric?: string
}

export interface BomRow {
  item: string
  qty: number
  unitEgp: number
  zone?: string
  note?: string
}

export interface Evidence {
  rtm: RtmRow[]
  bom: BomRow[]
  protection: { label: string; value: string }[]
}
