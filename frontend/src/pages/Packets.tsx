import { useMemo, useState } from 'react'
import { Pause, Play, Search, ShieldCheck, ShieldX, X } from 'lucide-react'
import { useLive } from '../lib/store'
import type { Packet } from '../lib/types'
import { f, hmsms, int } from '../lib/format'
import { PageHeader } from '../components/Shell'
import { Badge, Button, cx, Empty, KV, Panel, Readout, Segmented, toneColor, type Tone } from '../components/ui'
import { RUBRIC_CATEGORIES as R } from '../lib/rubric'

// Filter categories. Raw backend protocol codes (DENY_ACL_0x87, BLOCK_PORT_1883, …) are folded into these
// for filtering / distribution / colour, while badges always show the exact raw code.
export const VERDICTS = ['ALLOW', 'DENY', 'REPLAY', 'HMAC_FAIL', 'SPOOF', 'STATUS'] as const
export type VerdictCategory = (typeof VERDICTS)[number]
const CATEGORY_LABEL: Record<VerdictCategory, string> = { ALLOW: 'ALLOW', DENY: 'DENY', REPLAY: 'REPLAY', HMAC_FAIL: 'HMAC_FAIL', SPOOF: 'SPOOF·REVOKED', STATUS: 'LWT·STATUS' }
const CATEGORY_HINT: Record<VerdictCategory, string> = {
  ALLOW: 'ALLOW',
  DENY: 'DENY_CONNACK_0x87 · DENY_ACL_0x87 · BLOCK_PORT_1883 · DENY_UNSIGNED_OTA',
  REPLAY: 'DENY_REPLAY',
  HMAC_FAIL: 'DENY_HMAC',
  SPOOF: 'REVOKED · DENY_REVOKED · SPOOF',
  STATUS: 'LWT_OFFLINE and other broker status frames',
}

export function verdictCategory(raw: string | undefined | null): VerdictCategory {
  const v = String(raw ?? '').toUpperCase()
  if (v === 'ALLOW') return 'ALLOW'
  if (v === 'DENY_REPLAY' || v === 'REPLAY') return 'REPLAY'
  if (v === 'DENY_HMAC' || v === 'HMAC_FAIL' || v.includes('HMAC')) return 'HMAC_FAIL'
  if (v === 'REVOKED' || v === 'DENY_REVOKED' || v.includes('SPOOF') || v.includes('PHYSICS')) return 'SPOOF'
  if (v === 'DENY' || v.startsWith('DENY_') || v.startsWith('BLOCK_') || v.includes('REJECT')) return 'DENY'
  return 'STATUS'
}

const CATEGORY_TONE: Record<VerdictCategory, Tone> = { ALLOW: 'ok', DENY: 'crit', REPLAY: 'warn', HMAC_FAIL: 'warn', SPOOF: 'crit', STATUS: 'mute' }
/** Semantic tone for any raw verdict code. */
export const verdictTone = (v: string): Tone => CATEGORY_TONE[verdictCategory(v)]

function prettyPayload(p: string) {
  try {
    return JSON.stringify(JSON.parse(p), null, 2)
  } catch {
    return p
  }
}

function JsonView({ text }: { text: string }) {
  // tiny token colouriser — keys, strings, numbers, booleans
  const html = text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:e[+-]?\d+)?)/gi, (m, str, colon, kw, n) => {
      if (str) return colon ? `<span style="color:#94A3B8">${str}</span>${colon}` : `<span style="color:#D6CFC2">${str}</span>`
      if (kw) return `<span style="color:#14B8A6">${m}</span>`
      if (n) return `<span style="color:#F59E0B">${m}</span>`
      return m
    })
  return <pre className="num overflow-x-auto rounded-[4px] border border-line bg-sunken p-3 text-[11.5px] leading-[1.6] whitespace-pre-wrap text-dim" dangerouslySetInnerHTML={{ __html: html }} />
}

export function Packets() {
  const { packets, tick } = useLive()
  const [zone, setZone] = useState<'all' | 'zA' | 'zB' | 'zC' | 'sys'>('all')
  const [verdicts, setVerdicts] = useState<Set<string>>(new Set(VERDICTS))
  const [q, setQ] = useState('')
  const [paused, setPaused] = useState<Packet[] | null>(null)
  const [sel, setSel] = useState<Packet | null>(null)

  const source = paused ?? packets
  const counts = useMemo(() => {
    const c: Record<string, number> = {}
    for (const p of source) {
      const k = verdictCategory(p.verdict)
      c[k] = (c[k] ?? 0) + 1
    }
    return c
  }, [source])
  const zoneCounts = useMemo(() => {
    const c: Record<string, number> = { all: source.length }
    for (const p of source) {
      const z = ['zA', 'zB', 'zC'].includes(p.zone) ? p.zone : 'sys'
      c[z] = (c[z] ?? 0) + 1
    }
    return c
  }, [source])

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase()
    return source.filter((p) => {
      const z = ['zA', 'zB', 'zC'].includes(p.zone) ? p.zone : 'sys'
      if (zone !== 'all' && z !== zone) return false
      if (!verdicts.has(verdictCategory(p.verdict))) return false
      if (needle && !`${p.topic} ${p.clientId} ${p.payloadPreview} ${p.id}`.toLowerCase().includes(needle)) return false
      return true
    })
  }, [source, zone, verdicts, q])

  const threats = source.filter((p) => { const k = verdictCategory(p.verdict); return k !== 'ALLOW' && k !== 'STATUS' }).length
  const m = tick?.budgets.measured
  const total = source.length || 1

  const toggleVerdict = (v: string) =>
    setVerdicts((s) => {
      const n = new Set(s)
      if (n.has(v)) n.delete(v)
      else n.add(v)
      return n
    })

  return (
    <>
      <PageHeader
        code="02 · PACKETS"
        title="Packet Inspector"
        sub="Every MQTT, CoAP-bridged and LoRaWAN frame with its broker verdict. Security events (ACL denial, replay, HMAC failure, physics spoof) are interleaved in arrival order."
        rubric={R.connectivity}
        right={
          <Button variant={paused ? 'accent' : 'outline'} icon={paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />} onClick={() => setPaused(paused ? null : [...packets])}>
            {paused ? `Resume (${packets.length - paused.length} new)` : 'Pause stream'}
          </Button>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-px overflow-hidden rounded-md border border-line bg-line sm:grid-cols-3 xl:grid-cols-6">
        {[
          { l: 'Captured', v: int(source.length), u: 'frames' },
          { l: 'Rejected / flagged', v: int(threats), u: 'frames', t: threats ? ('crit' as Tone) : undefined },
          { l: 'Throughput', v: f(m?.msgPerSec, 1), u: 'msg/s' },
          { l: 'Bandwidth', v: int(m?.bytesPerSec), u: 'B/s' },
          { l: 'Latency p50', v: f(m?.p50LatencyMs, 1), u: 'ms' },
          { l: 'Latency p95', v: f(m?.p95LatencyMs, 1), u: 'ms', t: (m?.p95LatencyMs ?? 0) > 100 ? ('warn' as Tone) : undefined },
        ].map((s) => (
          <div key={s.l} className="bg-panel px-4 py-3">
            <Readout label={s.l} value={s.v} unit={s.u} tone={s.t} />
          </div>
        ))}
      </div>

      {/* verdict distribution */}
      <div className="mb-4 flex h-1.5 overflow-hidden rounded-full bg-white/[0.045]">
        {VERDICTS.map((v) => (counts[v] ? <div key={v} className="h-full transition-[width] duration-500" style={{ width: `${((counts[v] ?? 0) / total) * 100}%`, background: toneColor[verdictTone(v)], opacity: v === 'ALLOW' ? 0.5 : 1 }} title={`${CATEGORY_LABEL[v]} ${counts[v]} — ${CATEGORY_HINT[v]}`} /> : null))}
      </div>

      <div className="grid grid-cols-12 gap-4">
        <Panel
          className={cx('col-span-12', sel ? 'xl:col-span-8' : '')}
          kicker="STREAM"
          title={
            <span className="flex items-center gap-2">
              Live frames{' '}
              {!paused && (
                <span className="flex items-center gap-1 font-mono text-[10px] text-ok">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-ok" />
                  REC
                </span>
              )}
            </span>
          }
          rubric={R.connectivity}
          bodyClass="p-0"
        >
          {/* filters */}
          <div className="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5">
            <Segmented
              size="sm"
              value={zone}
              onChange={setZone}
              options={(['all', 'zA', 'zB', 'zC', 'sys'] as const).map((z) => ({ value: z, label: z === 'all' ? 'All zones' : z, count: zoneCounts[z] ?? 0 }))}
            />
            <div className="flex flex-wrap items-center gap-1">
              {VERDICTS.map((v) => {
                const on = verdicts.has(v)
                const t = verdictTone(v)
                return (
                  <button
                    key={v}
                    onClick={() => toggleVerdict(v)}
                    title={CATEGORY_HINT[v]}
                    className={cx('inline-flex h-6 items-center gap-1.5 rounded-[3px] border px-2 font-mono text-[10px] font-medium transition-colors', on ? '' : 'border-line text-faint line-through')}
                    style={on ? { borderColor: toneColor[t] + '55', color: toneColor[t], background: toneColor[t] + '10' } : undefined}
                  >
                    {CATEGORY_LABEL[v]}
                    <span className="opacity-70">{counts[v] ?? 0}</span>
                  </button>
                )
              })}
            </div>
            <div className="relative ml-auto">
              <Search className="pointer-events-none absolute top-1/2 left-2 h-3.5 w-3.5 -translate-y-1/2 text-dim" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="topic, client, payload…" className="h-7 w-56 rounded-[5px] border border-line bg-sunken pr-2 pl-7 font-mono text-[11.5px] text-ink placeholder:text-faint focus:border-accent/50 focus:outline-none" />
            </div>
          </div>

          <div className="max-h-[calc(100vh-330px)] min-h-[360px] overflow-auto">
            <table className="w-full border-collapse text-left">
              <thead className="sticky top-0 z-10 bg-panel">
                <tr className="border-b border-line">
                  {['Time', 'Zone', 'Client', 'Topic', 'Proto', 'QoS', 'R', 'Bytes', 'Lat ms', 'Seq', 'HMAC', 'Verdict'].map((h, i) => (
                    <th key={h} className={cx('label-caps px-3 py-2 font-medium whitespace-nowrap', i >= 5 && i <= 9 && 'text-right')}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.slice(0, 300).map((p) => {
                  const t = verdictTone(p.verdict)
                  const cat = verdictCategory(p.verdict)
                  const flagged = cat !== 'ALLOW' && cat !== 'STATUS'
                  return (
                    <tr
                      key={p.id + p.timestamp}
                      onClick={() => setSel(p)}
                      className={cx('row-in num cursor-pointer border-b border-line/60 text-[11.5px] transition-colors hover:bg-white/[0.03]', sel?.id === p.id && 'bg-accent/[0.06]', flagged && 'bg-crit/[0.035]')}
                    >
                      <td className="px-3 py-1.5 whitespace-nowrap text-dim">{hmsms(p.timestamp)}</td>
                      <td className="px-3 py-1.5 text-mute">{p.zone}</td>
                      <td className="px-3 py-1.5 whitespace-nowrap text-ink-2">{p.clientId}</td>
                      <td className="max-w-[280px] truncate px-3 py-1.5 text-ink" title={p.topic}>
                        {p.topic}
                      </td>
                      <td className="px-3 py-1.5 whitespace-nowrap text-dim">{p.protocol}</td>
                      <td className="px-3 py-1.5 text-right text-mute">{p.qos}</td>
                      <td className="px-3 py-1.5 text-right text-mute">{p.retain ? '●' : '·'}</td>
                      <td className="px-3 py-1.5 text-right text-ink-2">{p.bytes}</td>
                      <td className={cx('px-3 py-1.5 text-right', p.latencyMs > 100 ? 'text-warn' : 'text-ink-2')}>{f(p.latencyMs, 1)}</td>
                      <td className="px-3 py-1.5 text-right text-mute">{p.seq}</td>
                      <td className="px-3 py-1.5">{p.hmacValid ? <ShieldCheck className="h-3.5 w-3.5 text-ok/80" /> : <ShieldX className="h-3.5 w-3.5 text-crit" />}</td>
                      <td className="px-3 py-1.5">
                        <Badge tone={t}>{p.verdict}</Badge>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {rows.length === 0 && <Empty>No frames match the current filters</Empty>}
          </div>
        </Panel>

        {sel && (
          <Panel
            className="slide-in col-span-12 xl:sticky xl:top-0 xl:col-span-4 xl:self-start"
            kicker="FRAME"
            title={<span className="num">{sel.id}</span>}
            right={
              <div className="flex items-center gap-2">
                <Badge tone={verdictTone(sel.verdict)}>{sel.verdict}</Badge>
                <button onClick={() => setSel(null)} className="rounded p-1 text-dim hover:bg-white/[0.045] hover:text-ink" aria-label="Close">
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            }
          >
            <div className="num mb-3 rounded-[4px] border border-line bg-sunken px-3 py-2 text-[11.5px] break-all text-ink">{sel.topic}</div>
            <div className="mb-3 flex flex-wrap gap-1.5">
              <Badge tone="neutral">QoS {sel.qos}</Badge>
              <Badge tone={sel.retain ? 'accent' : 'mute'}>{sel.retain ? 'RETAINED' : 'retain 0'}</Badge>
              <Badge tone="neutral">{sel.bytes} B</Badge>
              <Badge tone={sel.latencyMs > 100 ? 'warn' : 'neutral'}>{f(sel.latencyMs, 1)} ms</Badge>
              <Badge tone="neutral">seq {sel.seq}</Badge>
              <Badge tone={sel.hmacValid ? 'ok' : 'crit'}>HMAC {sel.hmacValid ? 'VALID' : 'FAIL'}</Badge>
            </div>
            <KV k="Timestamp" v={hmsms(sel.timestamp)} />
            <KV k="Zone" v={sel.zone} />
            <KV k="Client ID" v={sel.clientId} />
            <KV k="Transport" v={sel.protocol} />
            <KV k="Defense verdict" v={sel.verdict} tone={verdictTone(sel.verdict)} />
            <KV k="Category" v={CATEGORY_LABEL[verdictCategory(sel.verdict)]} />
            <div className="label-caps mt-4 mb-2">Payload</div>
            <JsonView text={prettyPayload(sel.payloadPreview)} />
            <div className="label-caps mt-4 mb-2">Raw frame record</div>
            <JsonView text={JSON.stringify(sel, null, 2)} />
          </Panel>
        )}
      </div>
    </>
  )
}
