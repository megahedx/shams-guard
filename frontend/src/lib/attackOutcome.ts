// Derive an honest attack outcome from the tick that POST /api/attacks/{type} returns.
// The backend returns a full tick frame (not {verdict, blocked, brokerLog}), so the verdict is read from the
// newest security-relevant packet and the matching alarm. "blocked" is only claimed for a real deny verdict
// or a confirmed physics violation — never for ALLOW or a missing verdict.
import type { Alarm, AttackType, Packet, Tick } from './types'

export const SECURITY_TOPIC = 'shams/sys/security/events'

export const isBlockingVerdict = (v: string | undefined | null) => !!v && (/^(DENY_|BLOCK_)/.test(v) || v === 'REVOKED')

const EXPLAIN: Record<string, string> = {
  DENY_CONNACK_0x87: 'CONNACK 0x87 Not Authorized — client has no provisioned credentials; anonymous sessions disabled.',
  BLOCK_PORT_1883: 'Plaintext TCP :1883 refused — only the TLS listener (8883) accepts sessions.',
  DENY_ACL_0x87: 'PUBACK 0x87 — topic ACL denies this client write access to another zone’s command topic.',
  DENY_REPLAY: 'Authentic frame, stale sequence number (seq ≤ last_seen) — monotonic replay window rejects it.',
  DENY_HMAC: 'HMAC-SHA256 tag mismatch after a 1-byte flip — tampered frame dropped before the twin.',
  DENY_UNSIGNED_OTA: 'OTA manifest has no valid Ed25519 signature — firmware is never flashed.',
  DENY_REVOKED: 'Client credentials were revoked by the physics twin — frame refused at the broker.',
  REVOKED: 'Energy-conservation residual exceeded 3σ for 3 consecutive samples — zB_gw revoked; physics-estimated load in use.',
  ALLOW: 'Frame accepted by the broker.',
}

export interface DerivedOutcome {
  verdict: string
  blocked: boolean | null
  brokerLog: string
  detail: string
  residualKw?: number
  packet?: Packet
  alarm?: Alarm
}

export function packetLine(p: Packet) {
  return `${p.id} · ${p.clientId} → ${p.topic} · ${p.protocol} · seq ${p.seq} · ${p.verdict}`
}

const relevant = (p: Packet) => (p.verdict !== 'ALLOW' && p.verdict !== 'LWT_OFFLINE') || p.topic === SECURITY_TOPIC

export function deriveOutcome(attack: AttackType, tick: Tick, seenBefore: Set<string>): DerivedOutcome {
  const packets = Array.isArray(tick.packets) ? tick.packets : []
  const alarms = Array.isArray(tick.alarms) ? tick.alarms : []
  const fresh = packets.filter((p) => p && p.id && !seenBefore.has(p.id))
  const spoof = attack === 'authenticated_spoof'
  const b = tick.balance
  const physics = spoof && (b?.physicsViolation === true || tick.zones?.zB?.revoked === true)

  let pkt: Packet | undefined
  if (spoof) {
    pkt = physics
      ? (packets.find((p) => p.verdict === 'REVOKED' || p.topic === SECURITY_TOPIC) ?? packets.find((p) => p.verdict === 'DENY_REVOKED'))
      : (fresh.find((p) => p.clientId === 'zB_gw') ?? packets.find((p) => p.clientId === 'zB_gw'))
  } else {
    pkt = fresh.find(relevant) ?? fresh[0]
  }

  const raw = pkt?.verdict ?? ''
  const verdict = physics ? 'REVOKED' : raw
  const alarm = spoof ? alarms.find((a) => a.code === 'PHYSICS_VIOLATION_SPOOF') : alarms.find((a) => a.code === raw)
  const blocked: boolean | null = physics ? true : raw ? isBlockingVerdict(raw) : null

  let detail: string
  if (spoof && physics) detail = alarm?.detail ?? EXPLAIN.REVOKED
  else if (spoof) {
    const n = Math.min(3, Math.max(0, b?.violationDurationS ?? 0))
    const over = Math.abs(b?.residualKw ?? 0) > (b?.sigmaThresholdKw ?? 0.45)
    detail = `Stolen zB_gw credentials accepted by TLS · ACL · HMAC · seq. Physics twin ${over ? `confirming residual (${n}/3 samples > 3σ)` : 'watching the residual'} — not yet blocked.`
  } else if (!raw) detail = 'No verdict found in the returned tick — outcome unknown.'
  else detail = EXPLAIN[raw] ?? `Broker verdict ${raw}.`
  if (alarm && !(spoof && physics)) detail += ` Alarm ${alarm.id} (${alarm.code}) raised.`
  else if (alarm && spoof && physics) detail = `${alarm.id}: ${detail}`

  return {
    verdict: verdict || 'NO_VERDICT',
    blocked,
    brokerLog: pkt ? packetLine(pkt) : '',
    detail,
    residualKw: typeof b?.residualKw === 'number' ? b.residualKw : undefined,
    packet: pkt,
    alarm,
  }
}
