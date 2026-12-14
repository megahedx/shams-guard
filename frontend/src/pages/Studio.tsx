import { useEffect, useRef } from 'react'
import { AlertTriangle, BatteryWarning, CloudFog, Crosshair, Flame, Lock, Moon, PlugZap, Repeat, ServerCrash, ShieldCheck, Skull, Unplug, Waves, Binary, FileWarning, Zap, type LucideIcon } from 'lucide-react'
import { useLive, type AttackOutcome } from '../lib/store'
import type { AttackType, FaultType, HistoryPoint, Tick } from '../lib/types'
import { f, hms, signed } from '../lib/format'
import { PageHeader } from '../components/Shell'
import { Badge, Button, cx, Empty, Panel, Readout, RubricTag, Switch, toneColor, type Tone } from '../components/ui'
import { verdictTone } from './Packets'
import { RUBRIC_CATEGORIES as R } from '../lib/rubric'

const FAULT_META: { id: FaultType; name: string; icon: LucideIcon; desc: string; rubric: string; effect: (t: Tick) => { label: string; value: string; tone?: Tone } }[] = [
  { id: 'load_shedding', name: 'Load-Shedding Night', icon: Moon, desc: 'National grid out — village islanded on battery.', rubric: R.problem, effect: (t) => ({ label: 'P_batt', value: `${f(t.zones.zA.pBattKw)} kW` }) },
  { id: 'pv_soiling', name: 'Khamaseen PV Soiling', icon: CloudFog, desc: 'Dust storm coats the array; yield drops vs clean twin.', rubric: R.architecture, effect: (t) => ({ label: 'soiling', value: f(t.zones.zC.soilingIndex, 2), tone: t.zones.zC.soilingIndex > 0.2 ? 'warn' : undefined }) },
  { id: 'inverter_overheat', name: 'Inverter Overheat', icon: Flame, desc: 'Fan failure — thermal rise diverges from twin.', rubric: R.hardware, effect: (t) => ({ label: 'T_inv', value: `${f(t.zones.zA.tInverterC, 1)} °C`, tone: t.zones.zA.tInverterC > 70 ? 'crit' : t.zones.zA.tInverterC > 55 ? 'warn' : undefined }) },
  { id: 'battery_degradation', name: 'Battery Degradation', icon: BatteryWarning, desc: 'High internal resistance R0 — sag & lost autonomy.', rubric: R.architecture, effect: (t) => ({ label: 'autonomy', value: `${f(t.zones.zA.autonomyHours, 1)} h` }) },
  { id: 'overload_short', name: 'Overload / Short-Circuit', icon: Zap, desc: 'Overcurrent spike → edge fail-safe relay trip (no cloud).', rubric: R.firmware, effect: (t) => ({ label: 'K1', value: t.zones.zA.loadRelay ? 'CLOSED' : 'TRIPPED', tone: t.zones.zA.loadRelay ? undefined : 'crit' }) },
  { id: 'broker_outage', name: 'Broker Outage + Backfill', icon: ServerCrash, desc: 'Kill broker → LWT offline; toggle off to backfill.', rubric: R.security, effect: (t) => ({ label: 'buffered', value: `${t.zones.zA.bufferedCount} frm`, tone: t.zones.zA.bufferedCount ? 'warn' : undefined }) },
  { id: 'sensor_fault', name: 'Sensor Fault (ADC)', icon: Waves, desc: 'Corrupted GPIO34 reading — plausibility check.', rubric: R.hardware, effect: (t) => ({ label: 'V_batt', value: `${f(t.zones.zA.batteryV, 2)} V`, tone: t.zones.zA.batteryV < 40 || t.zones.zA.batteryV > 60 ? 'crit' : undefined }) },
]

const LAYERS = ['TLS', 'AUTH', 'ACL', 'SEQ', 'HMAC', 'SIG', 'PHYSICS'] as const
type Layer = (typeof LAYERS)[number]

const ATTACK_META: { id: AttackType; stage: string; name: string; icon: LucideIcon; technique: string; layer: Layer; expect: string }[] = [
  { id: 'anonymous_connect', stage: 'S1', name: 'Anonymous connect', icon: Unplug, technique: 'CONNECT with no username/cert', layer: 'AUTH', expect: 'CONNACK 0x87 Not Authorized' },
  { id: 'plaintext_1883', stage: 'S2', name: 'Plaintext port 1883', icon: Lock, technique: 'Sniffable TCP session to :1883', layer: 'TLS', expect: 'Port closed — TLS 8883 only' },
  { id: 'acl_cross_zone', stage: 'S3', name: 'Cross-zone ACL blackout', icon: PlugZap, technique: 'zC_lns → shams/zA/inv01/cmd {"loadRelay":false}', layer: 'ACL', expect: 'PUBACK 0x87 — topic ACL deny' },
  { id: 'replay_packet', stage: 'S4', name: 'Packet replay', icon: Repeat, technique: 'Re-send captured zA_dev frame (stale seq)', layer: 'SEQ', expect: 'Rejected — seq ≤ last_seen' },
  { id: 'hmac_tamper', stage: 'S5', name: 'HMAC byte tamper', icon: Binary, technique: 'Flip 1 byte of a signed payload', layer: 'HMAC', expect: 'HMAC-SHA256 mismatch — dropped' },
  { id: 'unsigned_ota', stage: 'S5·B', name: 'Unsigned OTA push', icon: FileWarning, technique: 'Firmware manifest without Ed25519 sig', layer: 'SIG', expect: 'Signature verify fails — not flashed' },
]

export function Studio() {
  const { tick, history, setFault, attack, climax, pending, attackOutcomes, packets, log } = useLive()
  const climaxRef = useRef<HTMLDivElement>(null)
  const spoofActive = !!tick?.activeAttacks.includes('authenticated_spoof')
  useEffect(() => {
    if (spoofActive) {
      climaxRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }, [spoofActive])
  if (!tick) return <Empty>Acquiring telemetry…</Empty>
  const active = new Set(tick.activeFaults)
  const secEvents = packets.filter((p) => p.verdict !== 'ALLOW' || p.zone === 'sys' || p.topic.startsWith('shams/sys/')).slice(0, 40)
  const redLog = log.filter((l) => l.source === 'red-team' || l.source === 'fault').slice(0, 30)

  return (
    <>
      <PageHeader
        code="03 · STUDIO"
        title="Red-Team & Fault Studio"
        sub="Inject physical faults and run the six-stage attack chain against the live stack. Each attack shows which defense layer stopped it, the broker log line, and, for the climax, the physics proof."
        rubric={R.security}
      />

      <div className="grid grid-cols-12 gap-4">
        {/* ----------------------------------------------------- climax (center stage above the fold) */}
        <div ref={climaxRef} id="stage-6-climax" className="col-span-12 xl:col-span-5">
          <Climax
            tick={tick}
            history={history}
            outcome={attackOutcomes.authenticated_spoof}
            busy={pending.has('attack:authenticated_spoof') || pending.has('climax')}
            onLaunch={() => void attack('authenticated_spoof')}
            onRearm={() => void climax()}
          />
        </div>

        {/* ----------------------------------------------------- attacks */}
        <Panel className="col-span-12 xl:col-span-7" kicker="RED TEAM" title="Attack chain · defense-in-depth" rubric={R.security} bodyClass="p-0">
          <div className="flex flex-wrap items-center gap-1 border-b border-line px-4 py-2.5">
            <span className="label-caps mr-2">Layers</span>
            {LAYERS.map((l) => {
              const hit = ATTACK_META.some((a) => a.layer === l && attackOutcomes[a.id]?.blocked === true) || (l === 'PHYSICS' && attackOutcomes.authenticated_spoof?.blocked === true)
              return (
                <span key={l} className={cx('flex h-6 items-center rounded-[3px] border px-2 font-mono text-[10px] font-medium', hit ? (l === 'PHYSICS' ? 'border-crit/50 bg-crit/10 text-crit' : 'border-ok/40 bg-ok/10 text-ok') : 'border-line text-dim')}>
                  {l}
                </span>
              )
            })}
          </div>
          <div className="divide-y divide-line">
            {ATTACK_META.map((a) => (
              <AttackRow key={a.id} meta={a} outcome={attackOutcomes[a.id]} busy={pending.has(`attack:${a.id}`)} onRun={() => void attack(a.id)} />
            ))}
          </div>
        </Panel>

        {/* ----------------------------------------------------- faults */}
        <Panel className="col-span-12" kicker="FAULTS" title="Fault injection" rubric={R.firmware} bodyClass="p-0" right={<Badge tone={active.size ? 'warn' : 'mute'}>{active.size} active</Badge>}>
          <div className="grid grid-cols-1 gap-px bg-line sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-7">
            {FAULT_META.map((fm) => {
              const on = active.has(fm.id)
              const busy = pending.has(`fault:${fm.id}`)
              const eff = fm.effect(tick)
              const Icon = fm.icon
              return (
                <div key={fm.id} className={cx('relative flex flex-col bg-panel p-4 transition-colors', on && 'bg-[#211C10]')}>
                  {on && <span className="absolute inset-x-0 top-0 h-[2px] bg-warn" />}
                  <div className="flex items-start justify-between gap-2">
                    <Icon className={cx('h-4 w-4', on ? 'text-warn' : 'text-dim')} strokeWidth={1.75} />
                    <Switch on={on} tone="warn" disabled={busy} onChange={(v) => void setFault(fm.id, v)} label={fm.name} />
                  </div>
                  <div className="mt-3 text-[12.5px] font-medium text-ink">{fm.name}</div>
                  <div className="mt-1 min-h-[30px] text-[11px] leading-snug text-dim">{fm.desc}</div>
                  <div className="mt-3 flex items-center justify-between border-t border-line pt-2.5">
                    <span className="label-caps">{eff.label}</span>
                    <span className="num text-[12px]" style={{ color: eff.tone ? toneColor[eff.tone] : '#F4EFE6' }}>
                      {eff.value}
                    </span>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <span className="num text-[10.5px] text-faint">{fm.id}</span>
                    <RubricTag tag={fm.rubric} />
                  </div>
                </div>
              )
            })}
          </div>
        </Panel>

        {/* ----------------------------------------------------- security log */}
        <Panel className="col-span-12 xl:col-span-7" kicker="SIEM" title="Security events · shams/sys/security/events" rubric={R.security} bodyClass="p-0">
          <div className="max-h-[340px] overflow-auto">
            {secEvents.length === 0 ? (
              <Empty>No rejected frames yet — launch a stage above</Empty>
            ) : (
              <table className="w-full text-left">
                <tbody>
                  {secEvents.map((p) => (
                    <tr key={p.id + p.timestamp} className="row-in num border-b border-line/60 text-[11px]">
                      <td className="px-4 py-1.5 whitespace-nowrap text-dim">{hms(p.timestamp)}</td>
                      <td className="px-2 py-1.5">
                        <Badge tone={verdictTone(p.verdict)}>{p.verdict}</Badge>
                      </td>
                      <td className="px-2 py-1.5 whitespace-nowrap text-ink-2">{p.clientId}</td>
                      <td className="max-w-[220px] truncate px-2 py-1.5 text-mute">{p.topic}</td>
                      <td className="max-w-[320px] truncate px-2 py-1.5 pr-4 text-dim" title={p.payloadPreview}>
                        {p.payloadPreview}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </Panel>
        <Panel className="col-span-12 xl:col-span-5" kicker="CONSOLE" title="Operator / red-team log" bodyClass="p-0">
          <div className="max-h-[340px] overflow-auto bg-sunken px-4 py-3 font-mono text-[11px] leading-relaxed">
            {redLog.length === 0 ? (
              <span className="text-faint">$ awaiting commands_</span>
            ) : (
              redLog.map((l) => (
                <div key={l.id} className="row-in flex gap-2">
                  <span className="shrink-0 text-faint">{hms(l.ts)}</span>
                  <span className={cx(l.level === 'crit' ? 'text-crit' : l.level === 'warn' ? 'text-warn' : l.level === 'ok' ? 'text-ok' : 'text-ink-2')}>{l.text}</span>
                </div>
              ))
            )}
          </div>
        </Panel>
      </div>
    </>
  )
}

function AttackRow({ meta, outcome, busy, onRun }: { meta: (typeof ATTACK_META)[number]; outcome?: AttackOutcome; busy: boolean; onRun: () => void }) {
  const Icon = meta.icon
  const tone = outcome ? verdictTone(outcome.verdict) : 'mute'
  return (
    <div className="grid grid-cols-[44px_1fr_auto] gap-x-3 px-4 py-3">
      <div className="flex flex-col items-center pt-0.5">
        <span className="num text-[10.5px] font-semibold text-dim">{meta.stage}</span>
        <Icon className="mt-1.5 h-4 w-4 text-faint" strokeWidth={1.75} />
      </div>
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12.5px] font-medium text-ink">{meta.name}</span>
          <Badge tone="mute">layer · {meta.layer}</Badge>
        </div>
        <div className="mt-0.5 truncate font-mono text-[10.5px] text-dim">{meta.technique}</div>
        {outcome ? (
          <div className="slide-in mt-2 rounded-[4px] border border-line bg-sunken px-3 py-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={tone}>{outcome.verdict}</Badge>
              {outcome.blocked === true && (
                <span className="flex items-center gap-1 text-[11px] text-ok">
                  <ShieldCheck className="h-3 w-3" /> blocked
                </span>
              )}
              {outcome.blocked === false && (
                <span className="flex items-center gap-1 text-[11px] text-crit">
                  <AlertTriangle className="h-3 w-3" /> NOT blocked
                </span>
              )}
              {outcome.blocked === null && <span className="text-[11px] text-dim">verdict unknown</span>}
              <span className="num ml-auto text-[10px] text-faint">
                {hms(outcome.at)} · {outcome.source === 'live' ? 'LIVE' : 'SIM'}
              </span>
            </div>
            {outcome.brokerLog && <div className="mt-1.5 font-mono text-[10.5px] break-words text-ink-2">› {outcome.brokerLog}</div>}
            {outcome.detail && <div className="mt-1 text-[11px] text-mute">{outcome.detail}</div>}
            {!outcome.brokerLog && !outcome.detail && <pre className="mt-1.5 max-h-28 overflow-auto font-mono text-[10px] text-dim">{JSON.stringify(outcome.raw, null, 2)}</pre>}
          </div>
        ) : (
          <div className="mt-1 font-mono text-[10.5px] text-faint">expected · {meta.expect}</div>
        )}
      </div>
      <Button size="sm" variant="danger" loading={busy} icon={<Crosshair className="h-3 w-3" />} onClick={onRun}>
        Launch
      </Button>
    </div>
  )
}

type ClimaxPhase = 'idle' | 'watching' | 'confirming' | 'revoked'

function Climax({ tick, history, outcome, busy, onLaunch, onRearm }: { tick: Tick; history: HistoryPoint[]; outcome?: AttackOutcome; busy: boolean; onLaunch: () => void; onRearm: () => void }) {
  const b = tick.balance
  const zB = tick.zones.zB
  const sigma = b.sigmaThresholdKw || 0.45
  const running = tick.activeAttacks.includes('authenticated_spoof') || !!outcome
  const viol = b.physicsViolation || zB.revoked
  const over = Math.abs(b.residualKw) > sigma
  const phase: ClimaxPhase = viol ? 'revoked' : running && over ? 'confirming' : running ? 'watching' : 'idle'
  const samples = viol ? 3 : over ? Math.min(2, Math.max(1, b.violationDurationS || 1)) : 0
  const powerOn = tick.zones.zA.loadRelay
  const phaseTone: Tone = phase === 'revoked' ? 'crit' : phase === 'confirming' ? 'warn' : phase === 'watching' ? 'accent' : 'mute'
  const phaseLabel = phase === 'revoked' ? 'VIOLATION CONFIRMED · zB_gw REVOKED' : phase === 'confirming' ? `CONFIRMING (${samples}/3)` : phase === 'watching' ? 'WATCHING RESIDUAL' : 'ARMED'
  return (
    <Panel className="h-full" kicker="STAGE 6 · CLIMAX" title="Authenticated meter spoof — energy theft" rubric={R.security} flash={viol}>
      <p className="text-[12px] leading-relaxed text-mute">
        Attacker holds <span className="num text-ink-2">zB_gw</span>'s stolen credentials. TLS, ACL, HMAC and sequence checks all <span className="text-ok">pass</span>. The meter reports <span className="num text-ink">0.90 kW</span> while the battery
        discharges far more. Only the physics twin can see it — and it needs <span className="text-ink-2">3 consecutive samples above 3σ</span> before it acts.
      </p>

      <button
        onClick={running ? onRearm : onLaunch}
        disabled={busy}
        className={cx(
          'group relative mt-4 flex w-full items-center gap-3 overflow-hidden rounded-md border px-4 py-3.5 text-left transition-colors disabled:opacity-60',
          running ? 'border-line-strong bg-white/[0.035] hover:bg-white/[0.065]' : 'border-crit bg-crit/[0.12] hover:bg-crit/[0.2]',
        )}
      >
        <Skull className={cx('h-5 w-5 shrink-0', running ? 'text-mute' : 'text-crit')} strokeWidth={1.75} />
        <div className="min-w-0">
          <div className="text-[13.5px] font-semibold text-ink">Stage 6 Climax: Authenticated Meter Spoof (Energy Theft)</div>
          <div className="num mt-0.5 text-[10.5px] text-dim">{running ? 'RE-ARM: POST /api/reset → load_shedding → authenticated_spoof' : 'POST /api/attacks/authenticated_spoof'}</div>
        </div>
        <span className={cx('num ml-auto shrink-0 text-[11px] font-semibold tracking-wider', running ? 'text-ink-2' : 'text-crit')}>{busy ? 'LAUNCHING…' : running ? 'RE-ARM ↻' : 'LAUNCH ▸'}</span>
      </button>

      {/* phase banner */}
      <div
        className={cx(
          'mt-4 flex items-center gap-3 rounded-[4px] border px-3 py-2',
          phase === 'revoked' ? 'border-crit/50 bg-crit/[0.08]' : phase === 'confirming' ? 'border-warn/50 bg-warn/[0.07]' : 'border-line bg-sunken',
        )}
      >
        <span className="num text-[11.5px] font-semibold tracking-wider" style={{ color: toneColor[phaseTone] }}>
          {phaseLabel}
        </span>
        <span className="ml-auto flex items-center gap-1" aria-label={`${samples} of 3 samples above threshold`}>
          {[1, 2, 3].map((i) => (
            <span
              key={i}
              className={cx('h-2.5 w-5 rounded-[2px] border', phase === 'confirming' && i <= samples && 'blink')}
              style={{
                borderColor: i <= samples ? (viol ? toneColor.crit : toneColor.warn) : 'rgba(244,239,230,0.14)',
                background: i <= samples ? (viol ? toneColor.crit : toneColor.warn) : 'transparent',
              }}
            />
          ))}
        </span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-px overflow-hidden rounded-[4px] border border-line bg-line">
        <ProofCell label="Reported" value={`${f(b.pLoadReportedKw)}`} unit="kW" tone={viol ? 'crit' : phase === 'confirming' ? 'warn' : 'neutral'} />
        <ProofCell label="P_batt" value={f(b.pBattKw)} unit="kW" tone="accent" />
        <ProofCell label="Residual" value={signed(b.residualKw)} unit="kW" tone={viol ? 'crit' : over ? 'warn' : 'ok'} />
      </div>

      <div className="mt-3">
        <div className="mb-1 flex items-center justify-between">
          <span className="font-mono text-[10.5px] text-dim">residual = P_pv + P_batt − P_loss − P_reported</span>
          <span className="num text-[10.5px]" style={{ color: toneColor[phaseTone] }}>
            {viol ? `violation for ${b.violationDurationS}s` : over ? `> 3σ · ${samples}/3` : 'within 3σ'}
          </span>
        </div>
        <ResidualChart history={history} sigma={sigma} revoked={viol} revokedAt={outcome?.revokedAt} />
      </div>

      <div className="mt-3 space-y-0">
        <Step done={running} label="Stolen creds pass TLS · ACL · HMAC · seq" />
        <Step done={over || viol} warn={!viol} crit={viol} label={`Conservation residual > 3σ (${f(sigma)} kW) ${viol ? '— confirmed 3/3' : over ? `— confirming ${samples}/3` : ''}`} />
        <Step done={zB.revoked} crit label="zB_gw auto-revoked at broker" />
        <Step done={zB.revoked} label={`Switched to physics-estimated load ${zB.revoked ? `(${f(zB.pLoadEstimatedKw)} kW)` : ''}`} />
        <Step done={zB.revoked && powerOn} ok label={`Village power ${powerOn ? 'stays ON' : 'OFF'} — no blackout`} />
      </div>

      {outcome?.brokerLog && (
        <div className={cx('mt-3 rounded-[4px] border px-3 py-2 font-mono text-[10.5px] text-ink-2', outcome.blocked ? 'border-crit/30 bg-crit/[0.05]' : 'border-line bg-sunken')}>
          › {outcome.brokerLog}
          {outcome.detail && <div className="mt-1 font-sans text-[11px] text-mute">{outcome.detail}</div>}
        </div>
      )}
    </Panel>
  )
}

/** Residual history with the 3σ threshold drawn in, amber confirmation samples and the revocation instant. */
function ResidualChart({ history, sigma, revoked, revokedAt }: { history: HistoryPoint[]; sigma: number; revoked: boolean; revokedAt?: string }) {
  const pts = history.slice(-90)
  const W = 400
  const H = 110
  if (pts.length < 2) return <div className="flex h-[110px] items-center justify-center rounded-[4px] border border-line bg-sunken text-[11px] text-dim">collecting residual samples…</div>
  const vals = pts.map((p) => p.residualKw)
  const yMax = Math.max(sigma * 1.6, ...vals.map((v) => v * 1.1))
  const yMin = Math.min(-sigma * 0.6, ...vals.map((v) => v * 1.1))
  const x = (i: number) => (i / (pts.length - 1)) * W
  const y = (v: number) => H - ((v - yMin) / (yMax - yMin)) * H
  const isOver = (v: number) => Math.abs(v) > sigma

  // revocation instant: exact tick if we know it, else the 3rd sample of the final over-threshold run
  let revokeIdx = -1
  if (revoked) {
    if (revokedAt) revokeIdx = pts.findIndex((p) => p.t === revokedAt)
    if (revokeIdx < 0) {
      let start = -1
      for (let i = vals.length - 1; i >= 0 && isOver(vals[i]); i--) start = i
      if (start >= 0 && start + 2 < vals.length) revokeIdx = start + 2
    }
  }
  const line = vals.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ')
  const thrY = y(sigma)
  const thrYNeg = y(-sigma)
  const showNeg = yMin < -sigma
  return (
    <div className="relative h-[110px] overflow-hidden rounded-[4px] border border-line bg-sunken">
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="absolute inset-0 h-full w-full">
        <rect x={0} y={0} width={W} height={thrY} fill={toneColor.warn} opacity={0.04} />
        <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="rgba(244,239,230,0.12)" vectorEffect="non-scaling-stroke" />
        <line x1={0} x2={W} y1={thrY} y2={thrY} stroke={toneColor.warn} strokeDasharray="5 4" strokeWidth={1.25} vectorEffect="non-scaling-stroke" />
        {showNeg && <line x1={0} x2={W} y1={thrYNeg} y2={thrYNeg} stroke={toneColor.warn} strokeDasharray="5 4" strokeWidth={1} opacity={0.5} vectorEffect="non-scaling-stroke" />}
        {revokeIdx >= 0 && <rect x={x(revokeIdx)} y={0} width={W - x(revokeIdx)} height={H} fill={toneColor.crit} opacity={0.06} />}
        <path d={line} fill="none" stroke="#B5AE9F" strokeWidth={1.5} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
        {revokeIdx >= 0 && <line x1={x(revokeIdx)} x2={x(revokeIdx)} y1={0} y2={H} stroke={toneColor.crit} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* sample markers as HTML so they stay round under the stretched viewBox */}
      {vals.map((v, i) =>
        isOver(v) ? (
          <span
            key={i}
            className="absolute h-[6px] w-[6px] -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{ left: `${(x(i) / W) * 100}%`, top: `${(y(v) / H) * 100}%`, background: revokeIdx >= 0 && i >= revokeIdx ? toneColor.crit : toneColor.warn }}
          />
        ) : null,
      )}
      <span className="num absolute left-1.5 rounded-[2px] bg-sunken/90 px-1 text-[10.5px] text-warn" style={{ top: `calc(${(thrY / H) * 100}% - 16px)` }}>
        3σ = {f(sigma)} kW
      </span>
      {revokeIdx >= 0 && (
        <span
          className="num absolute top-1 rounded-[2px] bg-crit/90 px-1 text-[10px] font-semibold text-white"
          style={{ left: `${(x(revokeIdx) / W) * 100}%`, transform: (x(revokeIdx) / W) > 0.7 ? 'translateX(calc(-100% - 4px))' : 'translateX(4px)' }}
        >
          REVOKED {hms(pts[revokeIdx].t)}
        </span>
      )}
    </div>
  )
}

function ProofCell({ label, value, unit, tone }: { label: string; value: string; unit: string; tone: Tone }) {
  return (
    <div className="bg-sunken px-3 py-2.5">
      <Readout label={label} value={value} unit={unit} tone={tone} size="md" />
    </div>
  )
}

function Step({ done, label, crit, ok, warn }: { done: boolean; label: string; crit?: boolean; ok?: boolean; warn?: boolean }) {
  const col = !done ? '#8A8375' : warn ? '#EAB308' : crit ? '#EF4444' : ok ? '#22C55E' : '#14B8A6'
  return (
    <div className="flex items-center gap-2.5 py-1">
      <span className="flex h-3.5 w-3.5 items-center justify-center rounded-full border" style={{ borderColor: col }}>
        {done && <span className="h-1.5 w-1.5 rounded-full" style={{ background: col }} />}
      </span>
      <span className={cx('text-[11.5px]', done ? 'text-ink-2' : 'text-faint')}>{label}</span>
      {done && crit && !warn && <AlertTriangle className="h-3 w-3 text-crit" />}
      {done && warn && <AlertTriangle className="h-3 w-3 text-warn" />}
    </div>
  )
}
