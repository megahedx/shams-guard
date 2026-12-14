import { useEffect, useState, type ReactNode } from 'react'
import { BrainCircuit, Fan, Power, Radio, Send, ShieldCheck, ShieldX, Timer, Zap } from 'lucide-react'
import { useLive } from '../lib/store'
import { useUi } from '../lib/ui'
import type { HistoryPoint, Tick } from '../lib/types'
import { ESP32_INFERENCE_EST_US, f, hms, int, usFmt } from '../lib/format'
import { PageHeader } from '../components/Shell'
import { Schematic } from '../components/Schematic'
import { BalancePanel } from '../components/Balance'
import { AlarmStrip } from '../components/Alarms'
import { TimeChart } from '../components/charts'
import { Badge, Button, cx, Empty, KV, Meter, Panel, Readout, Switch, toneColor, type Tone } from '../components/ui'
import { RUBRIC_CATEGORIES as R } from '../lib/rubric'

export function Overview() {
  const { tick, history } = useLive()
  if (!tick) return <Empty>Acquiring first telemetry frame…</Empty>
  return (
    <>
      <PageHeader
        code="01 · OVERVIEW"
        title="Microgrid Digital Twin"
        sub="Three-zone rural Delta microgrid. Every packet is checked twice: cryptographically at the broker, and physically against the energy-conservation twin."
        right={<ZoneStrip tick={tick} />}
      />
      <div className="grid grid-cols-12 gap-4">
        <div className="col-span-12 grid content-start gap-4 min-[1800px]:col-span-8">
          <Panel
            kicker="SCHEMATIC"
            title="Power & data topology"
            rubric={R.architecture}
            bodyClass="p-3"
            right={
              <div className="hidden items-center gap-3 text-[10.5px] text-dim md:flex">
                <Legend color="#F59E0B" label="P_pv" />
                <Legend color="#38BDF8" label="P_batt" />
                <Legend color="#CBD5E1" label="P_load" />
                <Legend color="#64748B" label="P_loss" />
                <Legend color="#64748B" label="telemetry" dashed />
              </div>
            }
          >
            <Schematic tick={tick} />
          </Panel>
          <AlarmStrip alarms={tick.alarms} rubric={R.connectivity} compact />
        </div>
        <div className="col-span-12 grid content-start gap-4 min-[1800px]:col-span-4 md:max-[1799px]:grid-cols-2">
          <BalancePanel tick={tick} history={history} rubric={R.architecture} />
          <ZoneDetail tick={tick} />
        </div>
        <ZoneAHero tick={tick} history={history} />
      </div>
    </>
  )
}

function Legend({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 font-mono">
      <svg width="16" height="4">
        <line x1="0" y1="2" x2="16" y2="2" stroke={color} strokeWidth={dashed ? 1 : 2.5} strokeDasharray={dashed ? '2 3' : '2 4'} strokeLinecap="round" />
      </svg>
      {label}
    </span>
  )
}

function ZoneStrip({ tick }: { tick: Tick }) {
  const { selectedZone, setSelectedZone } = useUi()
  return (
    <div className="flex items-center gap-1.5">
      {(['zA', 'zB', 'zC'] as const).map((z) => {
        const zone = tick.zones[z]
        const tone: Tone = zone.status === 'online' ? 'ok' : zone.status === 'offline' ? 'crit' : 'warn'
        return (
          <button
            key={z}
            onClick={() => setSelectedZone(z)}
            className={cx('flex h-8 items-center gap-2 rounded-[5px] border px-2.5 text-[11.5px] transition-colors', selectedZone === z ? 'border-accent/45 bg-accent/[0.06] text-ink' : 'border-line text-mute hover:text-ink')}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ background: toneColor[tone] }} />
            <span className="num">{z}</span>
            <span className="hidden text-dim lg:inline">{zone.protocol.split(/[ (]/)[0]}</span>
          </button>
        )
      })}
    </div>
  )
}

function ZoneDetail({ tick }: { tick: Tick }) {
  const { selectedZone } = useUi()
  if (selectedZone === 'zB') {
    const z = tick.zones.zB
    return (
      <Panel kicker="ZONE B" title={z.name} rubric={R.connectivity} right={<SecBadges trusted={z.trusted && !z.revoked} hmac={z.hmacValid} seq={z.seq} />} flash={z.revoked && tick.balance.physicsViolation}>
        <div className="grid grid-cols-3 gap-4">
          <Readout label="Reported" value={f(z.pLoadReportedKw)} unit="kW" tone={z.revoked || tick.balance.physicsViolation ? 'crit' : 'neutral'} />
          <Readout label="Physics est." value={f(z.pLoadEstimatedKw)} unit="kW" tone="accent" />
          <Readout label="True (lab)" value={f(z.pLoadTrueKw)} unit="kW" />
        </div>
        <div className="mt-3">
          <KV k="Protocol" v={z.protocol} />
          <KV k="AC voltage" v={`${f(z.voltageAcV, 1)} V`} />
          <KV k="Frequency" v={`${f(z.freqHz, 2)} Hz`} />
          <KV k="Power factor" v={f(z.powerFactor, 2)} />
          <KV k="Credential" v={z.revoked ? 'zB_gw REVOKED → twin estimator' : 'zB_gw trusted'} tone={z.revoked ? 'crit' : 'ok'} />
        </div>
      </Panel>
    )
  }
  if (selectedZone === 'zC') {
    const z = tick.zones.zC
    const lifeMonths = tick.budgets.designed.zCBatteryLifeMonths
    return (
      <Panel kicker="ZONE C" title={z.name} rubric={R.connectivity} right={<SecBadges trusted hmac={z.hmacValid} seq={z.seq} />}>
        <div className="grid grid-cols-3 gap-4">
          <Readout label="P_pv" value={f(z.pPvKw)} unit="kW" tone="solar" />
          <Readout label="Irradiance" value={int(z.irradianceWm2)} unit="W/m²" />
          <Readout label="Soiling" value={f(z.soilingIndex, 2)} tone={z.soilingIndex > 0.2 ? 'warn' : 'neutral'} />
        </div>
        <div className="mt-3">
          <KV k="Radio" v={`EU868 · SF${z.sf} · ${f(z.airtimeMs, 1)} ms airtime`} />
          <KV k="Duty cycle (1% limit)" v={`${f(z.dutyCyclePct, 3)} %`} tone={z.dutyCyclePct < 1 ? 'ok' : 'crit'} />
          <KV k="Payload" v={`${z.payloadBytes} B compact binary`} />
          <KV k="Node battery" v={`${int(z.batteryMv)} mV`} />
          <KV k="Designed life" v={`${f(lifeMonths, 1)} months`} />
        </div>
      </Panel>
    )
  }
  const z = tick.zones.zA
  return (
    <Panel kicker="ZONE A" title={z.name} rubric={R.connectivity} right={<SecBadges trusted hmac={z.hmacValid} seq={z.seq} />}>
      <div className="grid grid-cols-3 gap-4">
        <Readout label="RSSI" value={z.rssi} unit="dBm" tone={z.rssi > -70 ? 'neutral' : 'warn'} />
        <Readout label="T ambient" value={f(z.tAmbientC, 1)} unit="°C" />
        <Readout label="RH" value={f(z.humidityPct, 0)} unit="%" />
      </div>
      <div className="mt-3">
        <KV k="Protocol" v={z.protocol} />
        <KV k="Node status (LWT)" v={z.status} tone={z.status === 'online' ? 'ok' : 'crit'} />
        <KV k="Store-and-forward buffer" v={`${z.bufferedCount} frames`} tone={z.bufferedCount > 0 ? 'warn' : undefined} />
        <KV k="Charge relay K2" v={z.chargeRelay ? 'CLOSED' : 'OPEN'} />
        <KV k="Active faults" v={tick.activeFaults.length ? tick.activeFaults.join(', ') : 'none'} tone={tick.activeFaults.length ? 'warn' : undefined} />
      </div>
    </Panel>
  )
}

function SecBadges({ trusted, hmac, seq }: { trusted: boolean; hmac: boolean; seq: number }) {
  return (
    <div className="flex items-center gap-1.5">
      <Badge tone={hmac ? 'ok' : 'crit'}>
        {hmac ? <ShieldCheck className="h-3 w-3" /> : <ShieldX className="h-3 w-3" />}
        HMAC
      </Badge>
      {!trusted && <Badge tone="crit">REVOKED</Badge>}
      <Badge tone="mute">seq {seq}</Badge>
    </div>
  )
}

const TINYML_TONE: Record<string, Tone> = {
  NORMAL: 'ok',
  PV_SOILING: 'warn',
  INVERTER_OVERHEAT: 'crit',
  BATTERY_DEGRADATION: 'warn',
  OVERLOAD_SHORT: 'crit',
  SENSOR_FAULT: 'warn',
}

function autonomyStr(h: number) {
  if (!isFinite(h) || h >= 99) return '∞'
  const hh = Math.floor(h)
  const mm = Math.round((h - hh) * 60)
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`
}

function ZoneAHero({ tick, history }: { tick: Tick; history: HistoryPoint[] }) {
  const z = tick.zones.zA
  const discharging = z.pBattKw > 0.02
  const dT = isFinite(history[history.length - 1]?.tInverterTwinC) ? z.tInverterC - history[history.length - 1].tInverterTwinC : NaN
  const socTone: Tone = z.socPct < 20 ? 'crit' : z.socPct < 35 ? 'warn' : 'accent'
  const tTone: Tone = z.tInverterC > 70 ? 'crit' : z.tInverterC > 55 ? 'warn' : 'neutral'
  const mlTone = TINYML_TONE[z.tinymlClass] ?? 'warn'

  return (
    <Panel
      className="col-span-12"
      kicker="HERO · ZONE A"
      title="Battery & Inverter — live telemetry vs physics twin"
      rubric={R.hardware}
      flash={!z.loadRelay}
      right={
        <div className="flex items-center gap-1.5">
          <Badge tone={z.status === 'online' ? 'ok' : 'crit'} dot>
            inv01 {z.status.toUpperCase()}
          </Badge>
          <Badge tone="mute">
            <Radio className="h-3 w-3" /> {z.rssi} dBm
          </Badge>
          <Badge tone="mute">seq {z.seq}</Badge>
          <Badge tone="mute">{hms(tick.timestamp)}</Badge>
        </div>
      }
      bodyClass="p-0"
    >
      {/* readout rail */}
      <div className="grid grid-cols-2 divide-line border-b border-line sm:grid-cols-4 xl:grid-cols-8 xl:divide-x">
        <Cell>
          <Readout label="State of charge" value={f(z.socPct, 1)} unit="%" tone={socTone} size="lg" />
          <Meter className="mt-2" value={z.socPct / 100} tone={socTone} marker={0.2} />
        </Cell>
        <Cell>
          <Readout label="Battery V" value={f(z.batteryV, 2)} unit="V" size="lg" sub="GPIO34 · divider" />
        </Cell>
        <Cell>
          <Readout label="Battery I" value={f(z.batteryI, 1)} unit="A" size="lg" sub="GPIO35 · Hall" />
        </Cell>
        <Cell>
          <Readout label={discharging ? 'P_batt · discharge' : 'P_batt · charge'} value={f(Math.abs(z.pBattKw))} unit="kW" tone="accent" size="lg" sub={discharging ? '↓ bank → bus' : '↑ bus → bank'} />
        </Cell>
        <Cell>
          <Readout label="T inverter" value={f(z.tInverterC, 1)} unit="°C" tone={tTone} size="lg" sub={isFinite(dT) ? `Δ twin ${dT >= 0 ? '+' : ''}${dT.toFixed(1)} °C` : 'GPIO32 · NTC'} />
        </Cell>
        <Cell>
          <Readout label="Autonomy" value={autonomyStr(z.autonomyHours)} unit="h:m" size="lg" tone={z.autonomyHours < 2 ? 'crit' : z.autonomyHours < 4 ? 'warn' : 'neutral'} sub={<span className="inline-flex items-center gap-1"><Timer className="h-3 w-3" /> at current draw</span>} />
        </Cell>
        <Cell>
          <Readout label="Fan duty" value={z.fanDutyPct} unit="%" size="lg" tone={z.fanDutyPct === 0 && tick.activeFaults.includes('inverter_overheat') ? 'crit' : 'neutral'} sub="GPIO25 · PWM" />
        </Cell>
        <Cell>
          <Readout label="Edge buffer" value={z.bufferedCount} unit="frm" size="lg" tone={z.bufferedCount > 0 ? 'warn' : 'neutral'} sub={tick.brokerOnline ? 'broker reachable' : 'store-and-forward'} />
        </Cell>
      </div>

      <div className="grid grid-cols-12">
        <div className="col-span-12 border-line p-4 xl:col-span-9 xl:border-r">
          <div className="grid gap-6 lg:grid-cols-2">
            <div>
              <div className="label-caps mb-2">Power flows · kW · last 120 frames</div>
              <TimeChart
                rows={history}
                height={210}
                timeOf={(r) => hms(r.t)}
                formatY={(v) => v.toFixed(1)}
                series={[
                  { key: 'pv', label: 'P_pv', color: '#F59E0B', get: (r) => r.pPvKw, area: true },
                  { key: 'batt', label: 'P_batt', color: '#38BDF8', get: (r) => r.pBattKw },
                  { key: 'lrep', label: 'P_load reported', color: '#F1F5F9', get: (r) => r.pLoadReportedKw, width: 1.5 },
                  { key: 'ltrue', label: 'P_load true', color: '#94A3B8', get: (r) => r.pLoadTrueKw, dashed: true, width: 1.25 },
                ]}
              />
            </div>
            <div>
              <div className="label-caps mb-2">Inverter thermal · measured vs twin prediction band</div>
              <TimeChart
                rows={history}
                height={210}
                timeOf={(r) => hms(r.t)}
                formatY={(v) => v.toFixed(0)}
                hLines={[{ y: 70, label: 'T_trip 70 °C', color: '#F43F5E' }]}
                band={{ lo: (r) => r.tInverterTwinC - 2.5, hi: (r) => r.tInverterTwinC + 2.5, color: '#38BDF8', label: 'twin ±2.5 °C' }}
                series={[
                  { key: 'twin', label: 'Twin', color: '#38BDF8', get: (r) => r.tInverterTwinC, dashed: true, width: 1.25, unit: '°C' },
                  { key: 'tinv', label: 'T_inv', color: '#F1F5F9', get: (r) => r.tInverterC, width: 1.75, unit: '°C' },
                ]}
                rightSeries={[{ key: 'soc', label: 'SoC', color: '#34D399', get: (r) => r.socPct, axis: 'right', unit: '%', width: 1 }]}
                rightDomain={[0, 100]}
              />
            </div>
          </div>
        </div>

        <div className="col-span-12 grid content-start gap-0 divide-y divide-line sm:grid-cols-2 sm:divide-y-0 xl:col-span-3 xl:grid-cols-1 xl:divide-y">
          {/* TinyML */}
          <div className="p-4">
            <div className="mb-3 flex items-center justify-between">
              <span className="label-caps flex items-center gap-1.5">
                <BrainCircuit className="h-3.5 w-3.5" /> On-device TinyML
              </span>
              <RubricHint />
            </div>
            <div className="flex items-baseline gap-2">
              <span className="num text-[17px] font-semibold tracking-tight" style={{ color: toneColor[mlTone] }}>
                {z.tinymlClass}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <div className="label-caps">Confidence</div>
                <div className="num mt-1 text-[15px] text-ink">{f(z.tinymlConfidence * 100, 1)}%</div>
                <Meter className="mt-1.5" value={z.tinymlConfidence} tone={z.tinymlConfidence > 0.7 ? mlTone : 'mute'} marker={0.7} />
              </div>
              <div>
                <div className="label-caps">Latency</div>
                <div className="num mt-1 text-[15px] text-ink">
                  {usFmt(z.tinymlLatencyUs)} <span className="text-[11px] text-dim">µs (host)</span>
                </div>
                <div className="mt-1.5 font-mono text-[10px] text-dim">ESP32 target est. ~{ESP32_INFERENCE_EST_US} µs @240 MHz</div>
              </div>
            </div>
          </div>
          <OverrideControls tick={tick} />
        </div>
      </div>
    </Panel>
  )
}

function RubricHint() {
  const { rubric } = useUi()
  return rubric ? <Badge tone="accent">{R.firmware}</Badge> : null
}

function Cell({ children }: { children: ReactNode }) {
  return <div className="border-b border-line p-4 xl:border-b-0">{children}</div>
}

function OverrideControls({ tick }: { tick: Tick }) {
  const { zoneCmd, pending } = useLive()
  const z = tick.zones.zA
  const [loadRelay, setLoadRelay] = useState(z.loadRelay)
  const [chargeRelay, setChargeRelay] = useState(z.chargeRelay)
  const [fan, setFan] = useState(z.fanDutyPct)
  const [dirty, setDirty] = useState(false)

  useEffect(() => {
    if (!dirty) {
      setLoadRelay(z.loadRelay)
      setChargeRelay(z.chargeRelay)
      setFan(z.fanDutyPct)
    }
  }, [z.loadRelay, z.chargeRelay, z.fanDutyPct, dirty])

  const send = async () => {
    await zoneCmd({ loadRelay, chargeRelay, fanDutyPct: fan })
    setDirty(false)
  }

  return (
    <div className="p-4">
      <div className="mb-3 flex items-center justify-between">
        <span className="label-caps flex items-center gap-1.5">
          <Power className="h-3.5 w-3.5" /> Manual override
        </span>
        <span className="num text-[10px] text-faint">→ shams/zA/inv01/cmd</span>
      </div>
      <div className="space-y-2.5">
        <Row label="Load relay K1" sub="GPIO26 · opto + 1N4007" icon={<Zap className="h-3.5 w-3.5" />}>
          <Switch on={loadRelay} tone={loadRelay ? 'ok' : 'crit'} onChange={(v) => (setLoadRelay(v), setDirty(true))} label="Load relay" />
        </Row>
        <Row label="Charge relay K2" sub="GPIO27 · opto + 1N4007" icon={<Zap className="h-3.5 w-3.5" />}>
          <Switch on={chargeRelay} onChange={(v) => (setChargeRelay(v), setDirty(true))} label="Charge relay" />
        </Row>
        <div>
          <Row label="Fan duty" sub="GPIO25 · 25 kHz PWM" icon={<Fan className="h-3.5 w-3.5" />}>
            <span className="num text-[12px] text-ink">{fan}%</span>
          </Row>
          <input type="range" min={0} max={100} step={5} value={fan} onChange={(e) => (setFan(+e.target.value), setDirty(true))} className="mt-1.5 h-1 w-full cursor-pointer" />
        </div>
      </div>
      <div className="mt-3 flex items-center gap-2">
        <Button variant={dirty ? 'accent' : 'outline'} size="sm" icon={<Send className="h-3 w-3" />} loading={pending.has('cmd')} disabled={!dirty} onClick={() => void send()}>
          Send command
        </Button>
        {dirty && (
          <Button variant="ghost" size="sm" onClick={() => setDirty(false)}>
            Discard
          </Button>
        )}
        <span className="ml-auto font-mono text-[10px] text-faint">QoS 1 · HMAC</span>
      </div>
    </div>
  )
}

function Row({ label, sub, icon, children }: { label: string; sub: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="flex items-center gap-2.5">
      <span className="text-dim">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-[12px] text-ink-2">{label}</div>
        <div className="font-mono text-[10px] text-faint">{sub}</div>
      </div>
      {children}
    </div>
  )
}
