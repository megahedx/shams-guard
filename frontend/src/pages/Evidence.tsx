import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import { AlertTriangle, CheckCircle2, CircleDashed, RefreshCw, XCircle } from 'lucide-react'
import { api } from '../lib/api'
import { useLive } from '../lib/store'
import { FALLBACK_EVIDENCE, FALLBACK_ML } from '../lib/fallbackData'
import type { BomRow, Evidence as EvidenceT, MlMetrics, Tick } from '../lib/types'
import { bytes, ESP32_INFERENCE_EST_US, f, hms, int, pct, usFmt } from '../lib/format'
import { PageHeader } from '../components/Shell'
import { Sparkline } from '../components/charts'
import { Badge, Button, cx, Empty, Meter, Panel, Readout, Segmented, SourceBadge, toneColor, type Tone } from '../components/ui'
import { RUBRIC_CATEGORIES as R, RUBRIC_TOTAL, rubricFor, type RubricKey } from '../lib/rubric'

function useRemote<T>(fetcher: () => Promise<T>, fallback: T) {
  const { mode } = useLive()
  const [state, setState] = useState<{ data: T; live: boolean; error?: string; at?: string }>({ data: fallback, live: false })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (mode === 'connecting') return
    if (mode === 'fallback') {
      setState({ data: fallback, live: false, error: 'backend offline' })
      return
    }
    let alive = true
    fetcher()
      .then((d) => alive && setState({ data: d, live: true, at: new Date().toISOString() }))
      .catch((e) => alive && setState({ data: fallback, live: false, error: e instanceof Error ? e.message : String(e) }))
    return () => {
      alive = false
    }
  }, [mode, nonce])
  return { ...state, reload: () => setNonce((n) => n + 1) }
}

export function Evidence() {
  const { tick } = useLive()
  const ml = useRemote<MlMetrics>(api.mlMetrics, FALLBACK_ML)
  const ev = useRemote<EvidenceT>(api.evidence, FALLBACK_EVIDENCE)
  if (!tick) return <Empty>Acquiring telemetry…</Empty>
  return (
    <>
      <PageHeader
        code="05 · EVIDENCE"
        title="Budgets & Evidence"
        sub="Designed budgets set against what is being measured right now, the TinyML evaluation, and the requirements traceability matrix. Panels marked LOCAL FALLBACK show reference values because the backend was unreachable."
        rubric={R.testing}
      />
      <div className="grid grid-cols-12 gap-4">
        <Budgets tick={tick} />
        <MlPanel {...ml} />
        <Rtm {...ev} />
        <Bom rows={ev.data.bom.length ? ev.data.bom : FALLBACK_EVIDENCE.bom} live={ev.live && ev.data.bom.length > 0} designed={tick.budgets.designed.bomTotalEgp} />
        <LoraLife designed={tick.budgets.designed.zCBatteryLifeMonths} airtimeMs={tick.zones.zC.airtimeMs} sf={tick.zones.zC.sf} />
        <RubricMap />
      </div>
    </>
  )
}

// ------------------------------------------------------------------ budgets
function Budgets({ tick }: { tick: Tick }) {
  const { mode } = useLive()
  const d = tick.budgets.designed
  const m = tick.budgets.measured
  const lat = useRef<{ p50: number[]; p95: number[]; bps: number[] }>({ p50: [], p95: [], bps: [] })
  const lastTs = useRef('')
  if (lastTs.current !== tick.timestamp) {
    lastTs.current = tick.timestamp
    const push = (a: number[], v: number) => {
      a.push(v)
      if (a.length > 90) a.shift()
    }
    push(lat.current.p50, m.p50LatencyMs)
    push(lat.current.p95, m.p95LatencyMs)
    push(lat.current.bps, m.bytesPerSec)
  }
  const storageMeasured = (m.projectedKbPerDay * 365) / 1024
  const rows: { k: string; unit: string; designed: number; measured: number; digits: number; lowerBetter: boolean; note: string }[] = [
    { k: 'Data volume', unit: 'KB/day', designed: d.dataKbPerDay, measured: m.projectedKbPerDay, digits: 0, lowerBetter: true, note: 'frame sizes × deployed cadence' },
    { k: 'Storage', unit: 'MB/yr', designed: d.storageMbPerYear, measured: storageMeasured, digits: 0, lowerBetter: true, note: 'raw TSDB, before downsampling' },
  ]
  return (
    <Panel className="col-span-12" kicker="BUDGETS" title="Designed vs live-measured" rubric={R.budgets} right={<SourceBadge live={mode === 'live'} label="LIVE /ws/live" />} bodyClass="p-0">
      <div className="grid grid-cols-1 divide-y divide-line lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        {rows.map((r) => {
          const ratio = r.measured / (r.designed || 1)
          const tone: Tone = ratio <= 1.05 ? 'ok' : ratio <= 1.2 ? 'warn' : 'crit'
          return (
            <div key={r.k} className="p-4">
              <div className="label-caps">{r.k}</div>
              <div className="mt-2 flex items-baseline justify-between gap-2">
                <Readout label="Designed" value={f(r.designed, r.digits)} unit={r.unit} size="md" />
                <Readout label="Measured" value={f(r.measured, r.digits)} unit={r.unit} size="md" tone={tone} className="text-right" />
              </div>
              <div className="mt-3">
                <Meter value={Math.min(1, r.measured / (r.designed * 1.5))} tone={tone} marker={1 / 1.5} />
                <div className="mt-1.5 flex justify-between font-mono text-[10px] text-dim">
                  <span>{r.note}</span>
                  <span>{f(ratio * 100, 0)}% of design</span>
                </div>
              </div>
            </div>
          )
        })}
        <div className="p-4">
          <div className="label-caps">Latency · end-to-end</div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Readout label="p50" value={f(m.p50LatencyMs, 1)} unit="ms" size="md" />
            <Readout label="p95" value={f(m.p95LatencyMs, 1)} unit="ms" size="md" tone={m.p95LatencyMs > 100 ? 'warn' : 'ok'} />
          </div>
          <div className="relative mt-2">
            <Sparkline values={lat.current.p95} color="#14B8A6" height={30} />
          </div>
          <div className="mt-1 font-mono text-[10px] text-dim">REQ-NF-01 · p95 &lt; 100 ms</div>
        </div>
        <div className="p-4">
          <div className="label-caps">Throughput · availability</div>
          <div className="mt-2 grid grid-cols-2 gap-2">
            <Readout label="msg/s" value={f(m.msgPerSec, 1)} size="md" />
            <Readout label="Uptime" value={f(m.uptimePct, 2)} unit="%" size="md" tone={m.uptimePct >= 99.9 ? 'ok' : 'warn'} />
          </div>
          <Sparkline values={lat.current.bps} color="#94A3B8" height={30} className="mt-2" />
          <div className="mt-1 font-mono text-[10px] text-dim">{bytes(Math.round(m.bytesPerSec))}/s on the wire</div>
        </div>
      </div>
    </Panel>
  )
}

// ------------------------------------------------------------------ TinyML
function MlPanel({ data, live, error, reload }: { data: MlMetrics; live: boolean; error?: string; reload: () => void }) {
  const [norm, setNorm] = useState<'count' | 'row'>('row')
  const [hover, setHover] = useState<[number, number] | null>(null)
  const n = data.labels.length
  const rowSums = data.confusion.map((r) => r.reduce((a, b) => a + b, 0))
  const maxCount = Math.max(1, ...data.confusion.flat())
  const short = (l: string) =>
    ({ NORMAL: 'NORM', PV_SOILING: 'SOIL', INVERTER_OVERHEAT: 'HEAT', BATTERY_DEGRADATION: 'BATT', OVERLOAD_SHORT: 'SHORT', SENSOR_FAULT: 'SENS' })[l] ?? l.slice(0, 5)
  const cellVal = (i: number, j: number) => (norm === 'row' ? data.confusion[i][j] / (rowSums[i] || 1) : data.confusion[i][j] / maxCount)

  return (
    <Panel
      className="col-span-12 min-[1800px]:col-span-7"
      kicker="TINYML"
      title={<span className="num">{data.modelName}</span>}
      rubric={R.firmware}
      right={
        <div className="flex items-center gap-2">
          <SourceBadge live={live} label="LIVE /api/ml/metrics" />
          <Button size="sm" variant="ghost" icon={<RefreshCw className="h-3 w-3" />} onClick={reload} title={error}>
            <span className="sr-only">Reload</span>
          </Button>
        </div>
      }
    >
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-5">
        <Readout label="Accuracy" value={pct(data.accuracy)} unit="%" size="lg" tone="accent" />
        <Readout label="Macro F1" value={f(data.macroF1, 3)} size="lg" />
        <Readout label="Flash" value={data.flashBytes ? f(data.flashBytes / 1024, 1) : '—'} unit="KB" size="lg" />
        <Readout label="RAM arena" value={data.ramBytes ? f(data.ramBytes / 1024, 1) : '—'} unit="KB" size="lg" />
        <Readout label="Inference (host)" value={data.inferenceUs ? usFmt(data.inferenceUs) : '—'} unit="µs" size="lg" sub={`ESP32 target est. ~${ESP32_INFERENCE_EST_US} µs`} />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-4 sm:grid-cols-5">
        <div className="sm:col-span-2" />
        <div>
          <Meter value={data.flashBytes / (1.9 * 1024 * 1024)} tone="accent" />
          <div className="mt-1 font-mono text-[10.5px] text-faint">of 1.9 MB app slot</div>
        </div>
        <div>
          <Meter value={data.ramBytes / (320 * 1024)} tone="accent" />
          <div className="mt-1 font-mono text-[10.5px] text-faint">of 320 KB SRAM</div>
        </div>
        <div>
          <Meter value={ESP32_INFERENCE_EST_US / 1_000_000} tone="accent" />
          <div className="mt-1 font-mono text-[10.5px] text-faint">ESP32 est. of 1 s frame</div>
        </div>
      </div>

      <div className="mt-5 grid gap-6 lg:grid-cols-[auto_1fr]">
        {/* confusion matrix */}
        <div>
          <div className="mb-2 flex items-center justify-between gap-3">
            <span className="label-caps">Confusion matrix · true ↓ / predicted →</span>
            <Segmented size="sm" value={norm} onChange={setNorm} options={[{ value: 'row', label: 'Recall %' }, { value: 'count', label: 'Counts' }]} />
          </div>
          <div className="inline-grid gap-[2px]" style={{ gridTemplateColumns: `52px repeat(${n}, minmax(40px, 48px))` }}>
            <span />
            {data.labels.map((l, j) => (
              <span key={l} className={cx('num pb-1 text-center text-[10.5px]', hover?.[1] === j ? 'text-ink' : 'text-dim')}>
                {short(l)}
              </span>
            ))}
            {data.confusion.map((row, i) => (
              <Fragment key={i}>
                <span className={cx('num flex items-center justify-end pr-2 text-[10.5px]', hover?.[0] === i ? 'text-ink' : 'text-dim')}>{short(data.labels[i] ?? String(i))}</span>
                {row.map((c, j) => {
                  const v = cellVal(i, j)
                  const diag = i === j
                  const bg = diag ? `rgba(20,184,166,${0.08 + v * 0.75})` : c > 0 ? `rgba(239,68,68,${Math.min(0.75, 0.1 + v * 3)})` : 'rgba(244,239,230,0.03)'
                  return (
                    <div
                      key={j}
                      onMouseEnter={() => setHover([i, j])}
                      onMouseLeave={() => setHover(null)}
                      className={cx('num flex aspect-square items-center justify-center rounded-[2px] text-[10.5px] transition-shadow', hover?.[0] === i && hover?.[1] === j && 'ring-1 ring-ink/60')}
                      style={{ background: bg, color: diag && v > 0.5 ? '#0C0B09' : c ? '#F4EFE6' : '#8A8375' }}
                    >
                      {norm === 'row' ? (c ? f(v * 100, 0) : '·') : c}
                    </div>
                  )
                })}
              </Fragment>
            ))}
          </div>
          <div className="num mt-2 h-4 text-[10.5px] text-dim">
            {hover ? `true ${data.labels[hover[0]]} → pred ${data.labels[hover[1]]}: ${data.confusion[hover[0]][hover[1]]} (${f((data.confusion[hover[0]][hover[1]] / (rowSums[hover[0]] || 1)) * 100, 1)}% of row)` : `${int(rowSums.reduce((a, b) => a + b, 0))} held-out windows`}
          </div>
        </div>

        {/* per-class */}
        <div className="min-w-0">
          <div className="label-caps mb-2">Per-class</div>
          <table className="w-full text-left">
            <thead>
              <tr className="border-b border-line">
                {['Class', 'Precision', 'Recall', 'F1', 'n'].map((h, i) => (
                  <th key={h} className={cx('label-caps py-1.5 font-medium', i > 0 && 'text-right')}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {data.perClass.map((c) => (
                <tr key={c.label} className="border-b border-line/60">
                  <td className="num py-1.5 text-[11px] text-ink-2">{c.label}</td>
                  {[c.precision, c.recall, c.f1].map((v, i) => (
                    <td key={i} className="py-1.5 pl-3">
                      <div className="flex items-center justify-end gap-2">
                        <div className="hidden h-1 w-12 overflow-hidden rounded-full bg-white/[0.065] xl:block">
                          <div className="h-full rounded-full" style={{ width: `${v * 100}%`, background: v >= 0.9 ? toneColor.accent : v >= 0.8 ? toneColor.warn : toneColor.crit }} />
                        </div>
                        <span className="num w-10 text-right text-[11px] text-ink">{f(v, 3)}</span>
                      </div>
                    </td>
                  ))}
                  <td className="num py-1.5 text-right text-[11px] text-dim">{int(c.support)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data.limitations.length > 0 && (
            <div className="mt-4 rounded-[4px] border border-warn/25 bg-warn/[0.04] p-3">
              <div className="label-caps mb-1.5 flex items-center gap-1.5 text-warn">
                <AlertTriangle className="h-3 w-3" /> Sim-to-real limitations
              </div>
              <ul className="space-y-1">
                {data.limitations.map((l) => (
                  <li key={l} className="flex gap-2 text-[11.5px] leading-snug text-ink-2">
                    <span className="mt-[7px] h-px w-2 shrink-0 bg-warn/60" />
                    {l}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {data.trainedOn && <div className="mt-2 font-mono text-[10px] text-dim">dataset · {data.trainedOn}</div>}
        </div>
      </div>
    </Panel>
  )
}

// ------------------------------------------------------------------ RTM
function Rtm({ data, live, error, at }: { data: EvidenceT; live: boolean; error?: string; at?: string }) {
  const [filter, setFilter] = useState<'all' | 'F' | 'NF'>('all')
  const rows = data.rtm.length ? data.rtm : FALLBACK_EVIDENCE.rtm
  const shown = rows.filter((r) => filter === 'all' || (filter === 'F' ? /-F-/.test(r.req) : /-NF-/.test(r.req)))
  const pass = rows.filter((r) => r.status === 'PASS').length
  const fail = rows.filter((r) => r.status === 'FAIL').length
  return (
    <Panel
      className="col-span-12 min-[1800px]:col-span-5"
      kicker="RTM"
      title="Requirements traceability"
      rubric={R.testing}
      right={<SourceBadge live={live && data.rtm.length > 0} label="LIVE /api/evidence" />}
      bodyClass="p-0"
    >
      <div className="flex items-center gap-4 border-b border-line px-4 py-3">
        <div className="flex items-baseline gap-1.5">
          <span className="num text-[22px] leading-none font-medium text-ok">{pass}</span>
          <span className="num text-[12px] text-dim">/ {rows.length} pass</span>
        </div>
        <div className="flex h-1.5 flex-1 overflow-hidden rounded-full bg-white/[0.065]">
          <div className="h-full bg-ok" style={{ width: `${(pass / rows.length) * 100}%` }} />
          <div className="h-full bg-crit" style={{ width: `${(fail / rows.length) * 100}%` }} />
        </div>
        <Segmented size="sm" value={filter} onChange={setFilter} options={[{ value: 'all', label: 'All' }, { value: 'F', label: 'Func' }, { value: 'NF', label: 'Non-func' }]} />
      </div>
      <div className="max-h-[520px] overflow-auto">
        <table className="w-full text-left">
          <tbody>
            {shown.map((r) => {
              const tone: Tone = r.status === 'PASS' ? 'ok' : r.status === 'FAIL' ? 'crit' : 'warn'
              const Icon = r.status === 'PASS' ? CheckCircle2 : r.status === 'FAIL' ? XCircle : CircleDashed
              return (
                <tr key={r.req} className="border-b border-line/60 align-top">
                  <td className="num py-2 pr-2 pl-4 text-[11px] font-semibold whitespace-nowrap text-ink">{r.req}</td>
                  <td className="py-2 pr-2">
                    <div className="text-[11.5px] text-ink-2">{r.title}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {r.tests.map((t) => (
                        <span key={t} className="num rounded-[2px] border border-line px-1 text-[10.5px] text-mute">
                          {t}
                        </span>
                      ))}
                      {rubricFor(r.rubric) && <span className="num text-[10.5px] text-faint">· {rubricFor(r.rubric)}</span>}
                    </div>
                  </td>
                  <td className="py-2 pr-4 text-right">
                    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold" style={{ color: toneColor[tone] }}>
                      <Icon className="h-3.5 w-3.5" /> {r.status}
                    </span>
                    {r.lastRun && <div className="num mt-0.5 text-[10.5px] text-faint">{hms(r.lastRun)}</div>}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {!live && error && <div className="border-t border-line px-4 py-2 font-mono text-[10px] text-dim">fallback reason · {error}</div>}
      {live && at && <div className="border-t border-line px-4 py-2 font-mono text-[10px] text-dim">fetched {hms(at)}</div>}
    </Panel>
  )
}

// ------------------------------------------------------------------ BOM
function Bom({ rows, live, designed }: { rows: BomRow[]; live: boolean; designed: number }) {
  const [qty, setQty] = useState<Record<string, number>>({})
  useEffect(() => setQty({}), [rows])
  const total = rows.reduce((a, r) => a + (qty[r.item] ?? r.qty) * r.unitEgp, 0)
  const cap = 7500
  const byZone = useMemo(() => {
    const z: Record<string, number> = {}
    for (const r of rows) z[r.zone ?? '—'] = (z[r.zone ?? '—'] ?? 0) + (qty[r.item] ?? r.qty) * r.unitEgp
    return z
  }, [rows, qty])
  return (
    <Panel className="col-span-12 xl:col-span-7" kicker="BOM" title="Bill of materials · EGP" rubric={R.budgets} right={<SourceBadge live={live} label="LIVE /api/evidence" />} bodyClass="p-0">
      <div className="grid grid-cols-3 divide-x divide-line border-b border-line">
        <div className="px-4 py-3">
          <Readout label="Total" value={int(total)} unit="EGP" size="lg" tone={total > cap ? 'crit' : 'neutral'} />
        </div>
        <div className="px-4 py-3">
          <Readout label="Designed" value={int(designed)} unit="EGP" size="lg" sub={`Δ ${int(total - designed)}`} />
        </div>
        <div className="px-4 py-3">
          <Readout label="Cap REQ-NF-08" value={int(cap)} unit="EGP" size="lg" tone={total <= cap ? 'ok' : 'crit'} sub={total <= cap ? `${int(cap - total)} margin` : 'over budget'} />
        </div>
      </div>
      <div className="flex h-1.5">
        {Object.entries(byZone).map(([z, v], i) => (
          <div key={z} title={`${z} ${int(v)} EGP`} style={{ width: `${(v / (total || 1)) * 100}%`, background: ['#14B8A6', '#B5AE9F', '#F59E0B', '#8A8375', '#475569'][i % 5] }} />
        ))}
      </div>
      <div className="max-h-[380px] overflow-auto">
        <table className="w-full text-left">
          <thead className="sticky top-0 bg-panel">
            <tr className="border-b border-line">
              {['Item', 'Zone', 'Qty', 'Unit', 'Line'].map((h, i) => (
                <th key={h} className={cx('label-caps px-3 py-2 font-medium', i >= 2 && 'text-right')}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const q = qty[r.item] ?? r.qty
              return (
                <tr key={r.item} className="border-b border-line/60 text-[11.5px]">
                  <td className="px-3 py-1.5 text-ink-2">{r.item}</td>
                  <td className="num px-3 py-1.5 text-dim">{r.zone ?? '—'}</td>
                  <td className="px-3 py-1.5 text-right">
                    <input
                      type="number"
                      min={0}
                      value={q}
                      onChange={(e) => setQty((s) => ({ ...s, [r.item]: Math.max(0, parseInt(e.target.value || '0', 10)) }))}
                      className="num h-6 w-14 rounded-[3px] border border-line bg-sunken px-1.5 text-right text-[11.5px] text-ink outline-none focus:border-accent/50"
                    />
                  </td>
                  <td className="num px-3 py-1.5 text-right text-mute">{int(r.unitEgp)}</td>
                  <td className="num px-3 py-1.5 text-right text-ink">{int(q * r.unitEgp)}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  )
}

// ------------------------------------------------------------------ LoRa battery life
function LoraLife({ designed, airtimeMs, sf }: { designed: number; airtimeMs: number; sf: number }) {
  const [capMah, setCap] = useState(3000)
  const [intervalMin, setInterval_] = useState(10)
  const txMa = 44
  const wakeMa = 8
  const wakeS = 1.2
  const sleepUa = 3.5
  const selfDisPctMonth = 1.5
  const perUplinkMas = (airtimeMs / 1000) * txMa + wakeS * wakeMa
  const uplinksDay = (24 * 60) / intervalMin
  const mahDay = (perUplinkMas * uplinksDay) / 3600 + (sleepUa / 1000) * 24
  const months = capMah / (mahDay * 30.4 + capMah * (selfDisPctMonth / 100))
  const tone: Tone = months >= 36 ? 'ok' : months >= 24 ? 'warn' : 'crit'
  return (
    <Panel className="col-span-12 xl:col-span-5" kicker="ZONE C" title="LoRaWAN node battery life" rubric={R.budgets}>
      <div className="grid grid-cols-3 gap-4">
        <Readout label="Designed" value={f(designed, 1)} unit="months" size="lg" />
        <Readout label="Model" value={f(months, 1)} unit="months" size="lg" tone={tone} />
        <Readout label="Live airtime" value={f(airtimeMs, 1)} unit="ms" size="lg" sub={`SF${sf} · EU868`} />
      </div>
      <div className="mt-4 space-y-3">
        <label className="block">
          <div className="flex justify-between">
            <span className="label-caps">Uplink interval</span>
            <span className="num text-[11.5px] text-ink">{intervalMin} min</span>
          </div>
          <input type="range" min={1} max={60} value={intervalMin} onChange={(e) => setInterval_(+e.target.value)} className="mt-1 w-full" />
        </label>
        <label className="block">
          <div className="flex justify-between">
            <span className="label-caps">Cell capacity</span>
            <span className="num text-[11.5px] text-ink">{int(capMah)} mAh</span>
          </div>
          <input type="range" min={1000} max={6000} step={100} value={capMah} onChange={(e) => setCap(+e.target.value)} className="mt-1 w-full" />
        </label>
      </div>
      <div className="mt-4 grid grid-cols-2 gap-x-6 font-mono text-[10.5px] text-dim">
        <span>TX {txMa} mA × {f(airtimeMs, 0)} ms</span>
        <span className="text-right">{f(perUplinkMas, 1)} mA·s / uplink</span>
        <span>sleep {sleepUa} µA · self-dis {selfDisPctMonth}%/mo</span>
        <span className="text-right">{f(mahDay, 2)} mAh / day</span>
      </div>
      <div className="mt-3">
        <Meter value={months / 72} tone={tone} marker={36 / 72} />
        <div className="mt-1 flex justify-between font-mono text-[10.5px] text-faint">
          <span>0</span>
          <span>REQ-NF-06 · 36 mo</span>
          <span>72 mo</span>
        </div>
      </div>
      <Badge tone="mute" className="mt-3">
        interactive model · not a measurement
      </Badge>
    </Panel>
  )
}

// ------------------------------------------------------------------ rubric map
const RUBRIC_EVIDENCE: Record<RubricKey, string> = {
  problem: 'Load-shedding islanding & energy theft in an off-grid village · REQ-F / REQ-NF traceability matrix',
  architecture: '3-zone edge architecture · MQTT/TLS + CoAP + LoRaWAN · energy-conservation physics twin',
  hardware: '12-GPIO pin map (ADC1-only analog) · divider / RC / TVS / opto / flyback calcs · wokwi/diagram.json',
  firmware: 'firmware/core/shams_core.cpp dual-target HAL · 48/48 C++17 native unit tests passing · on-device TinyML tree',
  connectivity: 'shams/z*/… topic tree · QoS / retain / LWT · Packet Inspector · Node-RED dashboard',
  security: '7-stage attack chain (TLS · AUTH · ACL · SEQ · HMAC · SIG · PHYSICS) · auto-revocation · outage backfill',
  budgets: 'Designed vs measured data & storage · BOM in EGP · Zone C LoRaWAN battery life',
  testing: 'RTM with test IDs · TinyML confusion matrix · pytest backend suite · firmware unit tests',
  report: 'report/ write-up · Demo Director: 5 deterministic scenarios incl. the Stage 6 climax',
}

function RubricMap() {
  const entries = Object.entries(R) as [RubricKey, string][]
  const pts = (label: string) => Number(/·\s*(\d+)\s*pts/.exec(label)?.[1] ?? 0)
  const total = entries.reduce((a, [, l]) => a + pts(l), 0)
  return (
    <Panel className="col-span-12" kicker="CH.10 RUBRIC" title="Rubric coverage map" right={<Badge tone={total === RUBRIC_TOTAL ? 'ok' : 'warn'}>{total} / {RUBRIC_TOTAL} marks</Badge>} bodyClass="p-0">
      <div className="divide-y divide-line">
        {entries.map(([k, label]) => {
          const [name] = label.split(' · ')
          const p = pts(label)
          return (
            <div key={k} className="grid grid-cols-[minmax(0,240px)_56px_1fr] items-center gap-4 px-4 py-2.5 max-md:grid-cols-[1fr_56px]">
              <span className="text-[12.5px] font-medium text-ink">{name}</span>
              <span className="num text-right text-[12px] text-accent">{p} pts</span>
              <span className="text-[11.5px] leading-snug text-mute max-md:col-span-2">{RUBRIC_EVIDENCE[k]}</span>
            </div>
          )
        })}
      </div>
    </Panel>
  )
}
