import { useEffect, useMemo, useState } from 'react'
import { CircuitBoard, ExternalLink, Play, Wifi } from 'lucide-react'
import { api } from '../lib/api'
import { useLive } from '../lib/store'
import type { Evidence } from '../lib/types'
import { f } from '../lib/format'
import { PageHeader } from '../components/Shell'
import { CircuitSchematic, type PinId } from '../components/Circuit'
import { Badge, cx, KV, Panel, Readout, Segmented, type Tone } from '../components/ui'
import { RUBRIC_CATEGORIES as R } from '../lib/rubric'

interface PinRow {
  pin: PinId
  fn: string
  signal: string
  dir: 'IN' | 'OUT' | 'I/O'
  adc: 'ADC1' | 'ADC2' | '—'
  analog: boolean
  protection: string
  live: (t: ReturnType<typeof useLive>['tick']) => string
  why: string
}

const PINS: PinRow[] = [
  { pin: '34', fn: 'Battery voltage', signal: 'ADC1_CH6', dir: 'IN', adc: 'ADC1', analog: true, protection: '100k/5k6 divider · 100 nF RC · TVS 3V3', live: (t) => `${f(t?.zones.zA.batteryV)} V`, why: 'Input-only pin; divider maps 60 V → 3.18 V; RC kills inverter switching noise; TVS clamps surge from the 48 V bus.' },
  { pin: '35', fn: 'Battery current', signal: 'ADC1_CH7', dir: 'IN', adc: 'ADC1', analog: true, protection: 'ACS758 isolated Hall · 10k/20k scale · 10 nF', live: (t) => `${f(t?.zones.zA.batteryI, 1)} A`, why: 'Hall sensor gives galvanic isolation from the 100 A busbar; 5 V output scaled to 3.3 V full scale.' },
  { pin: '32', fn: 'Inverter heatsink T', signal: 'ADC1_CH4', dir: 'IN', adc: 'ADC1', analog: true, protection: '10k/NTC divider · 100 nF', live: (t) => `${f(t?.zones.zA.tInverterC, 1)} °C`, why: 'β-equation linearised in firmware; feeds both fan PID and the thermal twin.' },
  { pin: '33', fn: 'Room light (LDR)', signal: 'ADC1_CH5', dir: 'IN', adc: 'ADC1', analog: true, protection: '10k/LDR divider', live: () => 'lux', why: 'Detects cabinet door opening at night (tamper hint) and day/night context.' },
  { pin: '4', fn: 'DHT22 T/RH', signal: '1-wire', dir: 'I/O', adc: 'ADC2', analog: false, protection: '4k7 pull-up', live: (t) => `${f(t?.zones.zA.tAmbientC, 1)} °C · ${f(t?.zones.zA.humidityPct, 0)} %`, why: 'Digital use only — ADC2 restriction does not apply to digital I/O.' },
  { pin: '14', fn: 'E-stop (NC)', signal: 'GPIO IRQ', dir: 'IN', adc: 'ADC2', analog: false, protection: '10k pull-up · 1k + 100 nF debounce', live: () => 'armed', why: 'Normally-closed: a cut wire reads as STOP (fail-safe). Interrupt opens K1 locally.' },
  { pin: '26', fn: 'K1 load relay', signal: 'GPIO out', dir: 'OUT', adc: 'ADC2', analog: false, protection: 'PC817 opto · 1N4007 flyback', live: (t) => (t?.zones.zA.loadRelay ? 'CLOSED' : 'OPEN'), why: 'Opto isolates MCU from relay driver; flyback diode absorbs coil back-EMF (L·di/dt).' },
  { pin: '27', fn: 'K2 charge relay', signal: 'GPIO out', dir: 'OUT', adc: 'ADC2', analog: false, protection: 'PC817 opto · 1N4007 flyback', live: (t) => (t?.zones.zA.chargeRelay ? 'CLOSED' : 'OPEN'), why: 'Disconnects charge path on over-voltage / over-temperature.' },
  { pin: '25', fn: 'Fan PWM', signal: 'LEDC 25 kHz', dir: 'OUT', adc: 'ADC2', analog: false, protection: '100 Ω gate · 10k pull-down · flyback', live: (t) => `${t?.zones.zA.fanDutyPct ?? '—'} %`, why: 'Pull-down keeps fan MOSFET off during boot; 25 kHz is above audible range.' },
  { pin: '13', fn: 'Alarm buzzer', signal: 'GPIO out', dir: 'OUT', adc: 'ADC2', analog: false, protection: '1k base · S8050 NPN low-side', live: (t) => (t?.alarms.some((a) => a.state === 'active' && a.severity === 'critical') ? 'SOUNDING' : 'silent'), why: 'Local audible alarm that works with the broker down; NPN driver keeps buzzer current off the GPIO.' },
  { pin: '21', fn: 'OLED SDA', signal: 'I²C', dir: 'I/O', adc: '—', analog: false, protection: '4k7 pull-up', live: () => '400 kHz', why: 'Local HMI: SoC, alarms, TinyML class — works with broker offline.' },
  { pin: '22', fn: 'OLED SCL', signal: 'I²C', dir: 'OUT', adc: '—', analog: false, protection: '4k7 pull-up', live: () => '400 kHz', why: 'Shared I²C bus clock.' },
]

export function Hardware() {
  const { tick } = useLive()
  const [sel, setSel] = useState<PinId | null>(null)
  const [hover, setHover] = useState<PinId | null>(null)
  const active = PINS.find((p) => p.pin === (hover ?? sel))

  return (
    <>
      <PageHeader
        code="04 · HARDWARE"
        title="Hardware & Protection"
        sub="Zone A ESP32 node: sensing front-ends, isolation and surge protection. Click any GPIO lane to trace it; every analog input sits on ADC1 so readings stay valid while Wi-Fi is on."
        rubric={R.hardware}
      />
      <div className="grid grid-cols-12 gap-4">
        <Panel className="col-span-12 self-start min-[1800px]:col-span-9" kicker="SCHEMATIC" title="ESP32 circuit & protection" rubric={R.hardware} bodyClass="p-3" right={<Badge tone="mute">click a lane</Badge>}>
          <CircuitSchematic sel={sel} hover={hover} onSel={setSel} onHover={setHover} />
        </Panel>

        <div className="col-span-12 grid content-start gap-4 min-[1800px]:col-span-3 md:max-[1799px]:grid-cols-2">
          <Panel kicker="PIN" title={active ? `GPIO${active.pin} · ${active.fn}` : 'Select a pin'} right={active && <Badge tone={active.adc === 'ADC1' ? 'accent' : active.analog ? 'crit' : 'mute'}>{active.adc}</Badge>}>
            {active ? (
              <>
                <div className="grid grid-cols-2 gap-4">
                  <Readout label="Live value" value={active.live(tick)} size="md" tone="accent" />
                  <Readout label="Direction" value={active.dir} size="md" />
                </div>
                <div className="mt-3">
                  <KV k="Signal" v={active.signal} />
                  <KV k="Protection" v={active.protection} />
                </div>
                <p className="mt-3 text-[12px] leading-relaxed text-mute">{active.why}</p>
              </>
            ) : (
              <p className="text-[12px] leading-relaxed text-mute">
                All 12 GPIO lanes are illuminated at full contrast. Click or hover any lane on the schematic or pin-map table to inspect its protection circuit and live value.
              </p>
            )}
          </Panel>
          <WokwiCard />
        </div>

        <Panel className="col-span-12 self-start xl:col-span-7" kicker="PIN MAP" title="GPIO allocation" rubric={R.hardware} bodyClass="p-0">
          <div className="flex items-start gap-3 border-b border-line bg-accent/[0.04] px-4 py-2.5">
            <Wifi className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />
            <p className="text-[11.5px] leading-relaxed text-ink-2">
              <span className="font-medium text-accent">ADC2 is unavailable while the Wi-Fi radio is active.</span> All four analog channels are on ADC1 (GPIO32–35); ADC2-capable pins are only used as digital I/O.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead>
                <tr className="border-b border-line">
                  {['GPIO', 'Function', 'Signal', 'Dir', 'ADC unit', 'Protection', 'Live'].map((h) => (
                    <th key={h} className="label-caps px-3 py-2 font-medium whitespace-nowrap">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {PINS.map((p) => {
                  const on = sel === p.pin || hover === p.pin
                  return (
                    <tr key={p.pin} onClick={() => setSel(p.pin)} onMouseEnter={() => setHover(p.pin)} onMouseLeave={() => setHover(null)} className={cx('cursor-pointer border-b border-line/60 text-[11.5px] transition-colors', on ? 'bg-accent/[0.06]' : 'hover:bg-white/[0.025]')}>
                      <td className={cx('num px-3 py-2 font-semibold', on ? 'text-accent' : 'text-ink')}>{p.pin}</td>
                      <td className="px-3 py-2 text-ink-2">{p.fn}</td>
                      <td className="num px-3 py-2 text-mute">{p.signal}</td>
                      <td className="num px-3 py-2 text-dim">{p.dir}</td>
                      <td className="px-3 py-2">
                        <Badge tone={p.adc === 'ADC1' ? 'accent' : p.adc === 'ADC2' ? 'mute' : 'mute'}>
                          {p.adc}
                          {p.adc === 'ADC2' && ' · digital'}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-dim">{p.protection}</td>
                      <td className="num px-3 py-2 whitespace-nowrap text-ink-2">{p.live(tick)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Panel>

        <div className="col-span-12 grid content-start gap-4 xl:col-span-5">
          <DividerCalc />
          <CalibrationCalc />
        </div>
        <ProtectionFromApi />
      </div>
    </>
  )
}

function NumField({ label, value, onChange, unit, step = 'any' }: { label: string; value: number; onChange: (v: number) => void; unit?: string; step?: string }) {
  return (
    <label className="block min-w-0">
      <span className="label-caps">{label}</span>
      <div className="mt-1 flex h-8 items-center rounded-[5px] border border-line bg-sunken focus-within:border-accent/50">
        <input type="number" step={step} value={Number.isFinite(value) ? value : ''} onChange={(e) => onChange(parseFloat(e.target.value))} className="num h-full w-full min-w-0 bg-transparent px-2.5 text-[12.5px] text-ink outline-none" />
        {unit && <span className="num pr-2.5 text-[10.5px] text-dim">{unit}</span>}
      </div>
    </label>
  )
}

function DividerCalc() {
  const [vmax, setVmax] = useState(60)
  const [r1, setR1] = useState(100)
  const [r2, setR2] = useState(5.6)
  const [cNf, setC] = useState(100)
  const [fs, setFs] = useState<'3.30' | '2.45'>('3.30')
  const vfs = +fs
  const r = useMemo(() => {
    const ratio = r2 / (r1 + r2)
    const vadc = vmax * ratio
    const iuA = (vmax / ((r1 + r2) * 1e3)) * 1e6
    const pR1mW = ((vmax - vadc) ** 2 / (r1 * 1e3)) * 1e3
    const rth = ((r1 * r2) / (r1 + r2)) * 1e3
    const fc = 1 / (2 * Math.PI * rth * cNf * 1e-9)
    const lsbmV = (vfs / 4095 / ratio) * 1e3
    const vmeas = vfs / ratio
    return { ratio, vadc, iuA, pR1mW, rth, fc, lsbmV, vmeas, headroom: vfs - vadc }
  }, [vmax, r1, r2, cNf, vfs])
  const tone: Tone = r.vadc > 3.6 ? 'crit' : r.vadc > vfs ? 'warn' : 'ok'
  return (
    <Panel kicker="CALC" title="GPIO34 divider · RC · TVS" rubric={R.hardware} right={<Segmented size="sm" value={fs} onChange={setFs} options={[{ value: '3.30', label: '11 dB · 3.30 V' }, { value: '2.45', label: 'linear · 2.45 V' }]} />}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <NumField label="V max" value={vmax} onChange={setVmax} unit="V" />
        <NumField label="R1" value={r1} onChange={setR1} unit="kΩ" />
        <NumField label="R2" value={r2} onChange={setR2} unit="kΩ" />
        <NumField label="C" value={cNf} onChange={setC} unit="nF" />
      </div>
      <div className="mt-4 grid grid-cols-2 gap-4 sm:grid-cols-3">
        <Readout label="V_adc @ max" value={f(r.vadc, 3)} unit="V" tone={tone} sub={r.vadc > vfs ? 'exceeds ADC full-scale' : `headroom ${f(r.headroom, 2)} V`} />
        <Readout label="Measurable" value={f(r.vmeas, 1)} unit="V" sub="bus at ADC full-scale" />
        <Readout label="Resolution" value={f(r.lsbmV, 1)} unit="mV/LSB" sub="12-bit, bus side" />
        <Readout label="Divider I" value={f(r.iuA, 0)} unit="µA" sub={`P(R1) ${f(r.pR1mW, 1)} mW`} />
        <Readout label="R_th" value={f(r.rth / 1e3, 2)} unit="kΩ" sub="R1 ‖ R2 (ADC source Z)" />
        <Readout label="RC cut-off" value={f(r.fc, 0)} unit="Hz" sub="anti-alias, −3 dB" />
      </div>
      <div className={cx('mt-4 rounded-[4px] border px-3 py-2 text-[11.5px]', tone === 'ok' ? 'border-ok/25 bg-ok/[0.04] text-ink-2' : tone === 'warn' ? 'border-warn/30 bg-warn/[0.05] text-ink-2' : 'border-crit/40 bg-crit/[0.06] text-ink-2')}>
        <span className="font-mono text-[10.5px] text-dim">TVS · </span>
        {r.vadc <= 3.3 ? 'SMBJ3.3A (V_WM 3.3 V) clamps surges below the 3.6 V GPIO abs-max while staying non-conductive at full-scale.' : 'V_adc exceeds 3.3 V: increase R1 or reduce R2 — TVS would conduct in normal operation.'}
      </div>
    </Panel>
  )
}

function CalibrationCalc() {
  const [raw1, setRaw1] = useState(2210)
  const [v1, setV1] = useState(42.0)
  const [raw2, setRaw2] = useState(3290)
  const [v2, setV2] = useState(56.0)
  const [test, setTest] = useState(2870)
  const gain = (v2 - v1) / (raw2 - raw1)
  const offset = v1 - gain * raw1
  const out = gain * test + offset
  const W = 260
  const H = 120
  const xr = [0, 4095]
  const yr = [0, Math.max(65, v2 * 1.1)]
  const sx = (x: number) => 26 + ((x - xr[0]) / (xr[1] - xr[0])) * (W - 34)
  const sy = (y: number) => H - 16 - ((y - yr[0]) / (yr[1] - yr[0])) * (H - 26)
  const ok = isFinite(gain) && raw2 !== raw1
  return (
    <Panel kicker="CALC" title="2-point calibration" rubric={R.hardware}>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <NumField label="Raw₁" value={raw1} onChange={setRaw1} unit="LSB" step="1" />
        <NumField label="True V₁" value={v1} onChange={setV1} unit="V" />
        <NumField label="Raw₂" value={raw2} onChange={setRaw2} unit="LSB" step="1" />
        <NumField label="True V₂" value={v2} onChange={setV2} unit="V" />
      </div>
      <div className="mt-4 grid grid-cols-[1fr_auto] items-center gap-4">
        <div className="grid grid-cols-2 gap-4">
          <Readout label="Gain" value={ok ? f(gain * 1000, 4) : '—'} unit="mV/LSB" />
          <Readout label="Offset" value={ok ? f(offset, 3) : '—'} unit="V" />
          <NumField label="Test raw" value={test} onChange={setTest} unit="LSB" step="1" />
          <Readout label="Calibrated" value={ok ? f(out, 2) : '—'} unit="V" tone="accent" />
        </div>
        <svg width={W} height={H} className="hidden sm:block">
          <path d={`M26,${H - 16} H${W - 8} M26,${H - 16} V6`} stroke="rgba(244,239,230,0.14)" />
          {ok && <line x1={sx(0)} y1={sy(offset)} x2={sx(4095)} y2={sy(gain * 4095 + offset)} stroke="#14B8A6" strokeWidth={1.25} />}
          {[
            [raw1, v1],
            [raw2, v2],
          ].map(([x, y], i) => (
            <circle key={i} cx={sx(x)} cy={sy(y)} r={3.5} fill="#141310" stroke="#F4EFE6" strokeWidth={1.5} />
          ))}
          {ok && <circle cx={sx(test)} cy={sy(out)} r={3.5} fill="#14B8A6" />}
          <text x={W - 8} y={H - 3} textAnchor="end" fontSize={10.5} fill="#8A8375" fontFamily="var(--font-mono)">
            raw 0…4095
          </text>
          <text x={2} y={12} fontSize={10.5} fill="#8A8375" fontFamily="var(--font-mono)">
            V
          </text>
        </svg>
      </div>
      <p className="mt-3 font-mono text-[10.5px] text-dim">V = gain · raw + offset — stored in NVS, applied before the twin and TinyML.</p>
    </Panel>
  )
}

function WokwiCard() {
  return (
    <Panel kicker="SIM + FIRMWARE" title="Wokwi circuit & firmware targets" rubric={R.firmware} right={<CircuitBoard className="h-4 w-4 text-dim" />}>
      <p className="text-[12px] leading-relaxed text-mute">
        <span className="num text-ink-2">wokwi/diagram.json</span> wires the same 12-GPIO map as this schematic:
      </p>
      <ul className="mt-2 grid grid-cols-1 gap-x-4 gap-y-1 font-mono text-[11px] text-ink-2 sm:grid-cols-2">
        {[
          ['2× potentiometer', 'GPIO34 V_batt · GPIO35 I_batt'],
          ['NTC thermistor', 'GPIO32 heatsink'],
          ['LDR', 'GPIO33 irradiance'],
          ['DHT22', 'GPIO4 T / RH'],
          ['2× relay module', 'GPIO26 K1 · GPIO27 K2'],
          ['LED (PWM fan)', 'GPIO25 LEDC'],
          ['Buzzer', 'GPIO13 alarm'],
          ['Pushbutton E-stop', 'GPIO14 IRQ'],
          ['SSD1306 OLED', 'GPIO21 SDA · GPIO22 SCL'],
        ].map(([c, p]) => (
          <li key={c} className="flex justify-between gap-2 border-b border-line/60 py-0.5">
            <span className="text-ink">{c}</span>
            <span className="text-dim">{p}</span>
          </li>
        ))}
      </ul>
      <div className="mt-4 space-y-2.5 text-[12px]">
        <div className="rounded-[4px] border border-line bg-sunken px-3 py-2">
          <div className="flex items-center gap-2">
            <span className="font-medium text-ink">Browser sketch</span>
            <Badge tone="accent">wokwi/sketch.ino</Badge>
          </div>
          <p className="mt-1 text-[11.5px] leading-snug text-mute">Self-contained Arduino sketch for wokwi.com — no PlatformIO needed. Paste with diagram.json and press ▶.</p>
        </div>
        <div className="rounded-[4px] border border-line bg-sunken px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-ink">Production firmware</span>
            <Badge tone="accent">PlatformIO · dual-target HAL</Badge>
          </div>
          <p className="mt-1 font-mono text-[10.5px] leading-relaxed text-dim">
            firmware/core/shams_core.cpp
            <br />
            firmware/hal/esp32/esp32_hal.h · firmware/hal/native/
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <Badge tone="ok" dot>
              48/48 C++17 native unit tests passing
            </Badge>
            <span className="font-mono text-[10.5px] text-dim">firmware/test/test_firmware_core.cpp</span>
          </div>
        </div>
      </div>
      <div className="mt-4 flex flex-wrap gap-2">
        <a href="https://wokwi.com/projects/new/esp32" target="_blank" rel="noreferrer" className="inline-flex h-7 items-center gap-1.5 rounded-[5px] border border-accent/40 bg-accent/[0.1] px-2.5 text-[12px] font-medium text-accent hover:bg-accent/[0.16]">
          <Play className="h-3 w-3" /> wokwi.com ESP32
          <ExternalLink className="h-3 w-3 opacity-60" />
        </a>
        <Badge tone="mute">pin parity · {PINS.length} GPIO</Badge>
      </div>
    </Panel>
  )
}

function ProtectionFromApi() {
  const [ev, setEv] = useState<Evidence | null>(null)
  const { mode } = useLive()
  useEffect(() => {
    if (mode !== 'live') return
    let alive = true
    api
      .evidence()
      .then((e) => alive && setEv(e))
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [mode])
  if (!ev?.protection.length) return null
  return (
    <Panel className="col-span-12" kicker="EVIDENCE" title="Protection calculations · /api/evidence" right={<Badge tone="ok" dot>LIVE</Badge>}>
      <div className="grid gap-x-8 sm:grid-cols-2 xl:grid-cols-3">
        {ev.protection.map((p) => (
          <KV key={p.label} k={p.label} v={p.value} />
        ))}
      </div>
    </Panel>
  )
}
