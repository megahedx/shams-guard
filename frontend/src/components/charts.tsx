// Dependency-free SVG charts. Pixel-snapped, resize-aware, tabular readouts.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react'

export function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [size, setSize] = useState({ w: 0, h: 0 })
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(([e]) => {
      const r = e.contentRect
      setSize((s) => (Math.abs(s.w - r.width) < 0.5 && Math.abs(s.h - r.height) < 0.5 ? s : { w: r.width, h: r.height }))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, size] as const
}

export interface Series<R> {
  key: string
  label: string
  color: string
  get: (r: R) => number
  dashed?: boolean
  width?: number
  area?: boolean
  unit?: string
  axis?: 'left' | 'right'
}

function niceTicks(lo: number, hi: number, n = 4) {
  const span = hi - lo || 1
  const step0 = span / n
  const mag = 10 ** Math.floor(Math.log10(step0))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n + 0.5) ?? step0
  const start = Math.ceil(lo / step) * step
  const out: number[] = []
  for (let v = start; v <= hi + 1e-9; v += step) out.push(+v.toFixed(6))
  return out
}

function domainOf<R>(rows: R[], series: Series<R>[], extra: number[] = [], fixed?: [number, number]): [number, number] {
  if (fixed) return fixed
  let lo = Infinity
  let hi = -Infinity
  for (const r of rows)
    for (const s of series) {
      const v = s.get(r)
      if (isFinite(v)) {
        lo = Math.min(lo, v)
        hi = Math.max(hi, v)
      }
    }
  for (const v of extra) {
    lo = Math.min(lo, v)
    hi = Math.max(hi, v)
  }
  if (!isFinite(lo)) return [0, 1]
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.12
  return [lo - pad, hi + pad]
}

function pathOf<R>(rows: R[], get: (r: R) => number, x: (i: number) => number, y: (v: number) => number) {
  let d = ''
  let pen = false
  rows.forEach((r, i) => {
    const v = get(r)
    if (!isFinite(v)) {
      pen = false
      return
    }
    d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`
    pen = true
  })
  return d
}

export function TimeChart<R>({
  rows,
  series,
  rightSeries,
  band,
  height = 220,
  yDomain,
  rightDomain,
  hLines = [],
  xLabel,
  formatY = (v) => v.toFixed(1),
  formatRight = (v) => v.toFixed(0),
  timeOf,
  legend = true,
}: {
  rows: R[]
  series: Series<R>[]
  rightSeries?: Series<R>[]
  band?: { lo: (r: R) => number; hi: (r: R) => number; color: string; label: string; axis?: 'left' | 'right' }
  height?: number
  yDomain?: [number, number]
  rightDomain?: [number, number]
  hLines?: { y: number; label: string; color: string; dashed?: boolean }[]
  xLabel?: string
  formatY?: (v: number) => string
  formatRight?: (v: number) => string
  timeOf?: (r: R) => string
  legend?: boolean
}) {
  const [ref, { w }] = useSize<HTMLDivElement>()
  const [hover, setHover] = useState<number | null>(null)
  const padL = 40
  const padR = rightSeries?.length ? 40 : 10
  const padT = 8
  const padB = 20
  const W = Math.max(0, w)
  const H = height
  const iw = Math.max(1, W - padL - padR)
  const ih = H - padT - padB

  const bandOnLeft = band && band.axis !== 'right'
  const lDom = useMemo(
    () => domainOf(rows, series, [...hLines.map((h) => h.y), ...(bandOnLeft ? rows.flatMap((r) => [band!.lo(r), band!.hi(r)]).filter(isFinite) : [])], yDomain),
    [rows, series, hLines, band, bandOnLeft, yDomain],
  )
  const rDom = useMemo(
    () => (rightSeries?.length ? domainOf(rows, rightSeries, band && !bandOnLeft ? rows.flatMap((r) => [band.lo(r), band.hi(r)]).filter(isFinite) : [], rightDomain) : ([0, 1] as [number, number])),
    [rows, rightSeries, rightDomain, band, bandOnLeft],
  )
  const n = Math.max(rows.length, 2)
  const x = (i: number) => padL + (i / (n - 1)) * iw
  const yL = (v: number) => padT + ih - ((v - lDom[0]) / (lDom[1] - lDom[0] || 1)) * ih
  const yR = (v: number) => padT + ih - ((v - rDom[0]) / (rDom[1] - rDom[0] || 1)) * ih
  const ticks = niceTicks(lDom[0], lDom[1])
  const rTicks = rightSeries?.length ? niceTicks(rDom[0], rDom[1]) : []

  const bandPath = useMemo(() => {
    if (!band || rows.length < 2) return ''
    const yb = bandOnLeft ? yL : yR
    const top: string[] = []
    const bot: string[] = []
    rows.forEach((r, i) => {
      const lo = band.lo(r)
      const hi = band.hi(r)
      if (isFinite(lo) && isFinite(hi)) {
        top.push(`${x(i).toFixed(1)},${yb(hi).toFixed(1)}`)
        bot.unshift(`${x(i).toFixed(1)},${yb(lo).toFixed(1)}`)
      }
    })
    return top.length ? `M${top.join('L')}L${bot.join('L')}Z` : ''
  }, [rows, band, w, lDom, rDom])

  const onMove = (e: MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    const px = e.clientX - r.left
    const i = Math.round(((px - padL) / iw) * (n - 1))
    setHover(i >= 0 && i < rows.length ? i : null)
  }

  const all = [...series, ...(rightSeries ?? [])]
  const hv = hover != null ? rows[hover] : rows[rows.length - 1]

  return (
    <div className="w-full">
      {legend && (
        <div className="mb-2 flex flex-wrap items-center gap-x-4 gap-y-1">
          {all.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5 text-[11px] text-mute">
              <svg width="14" height="6">
                <line x1="0" y1="3" x2="14" y2="3" stroke={s.color} strokeWidth={2} strokeDasharray={s.dashed ? '3 2' : undefined} />
              </svg>
              {s.label}
              {hv && <span className="num text-ink-2">{isFinite(s.get(hv)) ? (s.axis === 'right' ? formatRight(s.get(hv)) : formatY(s.get(hv))) : '—'}</span>}
              {s.unit && <span className="num text-[10px] text-dim">{s.unit}</span>}
            </span>
          ))}
          {band && (
            <span className="inline-flex items-center gap-1.5 text-[11px] text-mute">
              <span className="h-2 w-3.5 rounded-[1px]" style={{ background: band.color, opacity: 0.35 }} />
              {band.label}
            </span>
          )}
          {hover != null && timeOf && hv && <span className="num ml-auto text-[10.5px] text-dim">{timeOf(hv)}</span>}
        </div>
      )}
      <div ref={ref} className="relative w-full" style={{ height: H }}>
        {W > 0 && (
          <svg width={W} height={H} className="block select-none" onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
            {ticks.map((t) => (
              <g key={t}>
                <line x1={padL} x2={W - padR} y1={Math.round(yL(t)) + 0.5} y2={Math.round(yL(t)) + 0.5} stroke="rgba(244,239,230,0.06)" />
                <text x={padL - 8} y={yL(t) + 3.5} textAnchor="end" className="num" fontSize="10" fill="#9AA8BA">
                  {formatY(t)}
                </text>
              </g>
            ))}
            {rTicks.map((t) => (
              <text key={'r' + t} x={W - padR + 8} y={yR(t) + 3.5} className="num" fontSize="10" fill="#8A8375">
                {formatRight(t)}
              </text>
            ))}
            {[0, 0.25, 0.5, 0.75, 1].map((p) => (
              <line key={p} x1={Math.round(padL + p * iw) + 0.5} x2={Math.round(padL + p * iw) + 0.5} y1={padT} y2={padT + ih} stroke="rgba(244,239,230,0.035)" />
            ))}
            <line x1={padL} x2={W - padR} y1={padT + ih + 0.5} y2={padT + ih + 0.5} stroke="rgba(244,239,230,0.12)" />
            {bandPath && <path d={bandPath} fill={band!.color} opacity={0.13} />}
            {hLines.map((h) => (
              <g key={h.label}>
                <line x1={padL} x2={W - padR} y1={yL(h.y)} y2={yL(h.y)} stroke={h.color} strokeDasharray={h.dashed === false ? undefined : '4 4'} strokeWidth={1} opacity={0.75} />
                <text x={W - padR - 4} y={yL(h.y) - 4} textAnchor="end" className="num" fontSize="10.5" fill={h.color}>
                  {h.label}
                </text>
              </g>
            ))}
            {series.map((s) => {
              const d = pathOf(rows, s.get, x, yL)
              return (
                <g key={s.key}>
                  {s.area && d && <path d={`${d}L${x(rows.length - 1)},${padT + ih}L${x(0)},${padT + ih}Z`} fill={s.color} opacity={0.07} />}
                  <path d={d} fill="none" stroke={s.color} strokeWidth={s.width ?? 1.5} strokeDasharray={s.dashed ? '4 3' : undefined} strokeLinejoin="round" />
                </g>
              )
            })}
            {rightSeries?.map((s) => (
              <path key={s.key} d={pathOf(rows, s.get, x, yR)} fill="none" stroke={s.color} strokeWidth={s.width ?? 1.25} strokeDasharray={s.dashed ? '4 3' : undefined} />
            ))}
            {/* live head markers */}
            {rows.length > 0 &&
              hover == null &&
              all.map((s) => {
                const v = s.get(rows[rows.length - 1])
                if (!isFinite(v)) return null
                const yy = s.axis === 'right' ? yR(v) : yL(v)
                return <circle key={'h' + s.key} cx={x(rows.length - 1)} cy={yy} r={2.5} fill={s.color} stroke="#FFFFFF" strokeWidth={1.5} />
              })}
            {hover != null && (
              <g>
                <line x1={x(hover)} x2={x(hover)} y1={padT} y2={padT + ih} stroke="rgba(241,245,249,0.35)" />
                {all.map((s) => {
                  const v = s.get(rows[hover])
                  if (!isFinite(v)) return null
                  return <circle key={'c' + s.key} cx={x(hover)} cy={s.axis === 'right' ? yR(v) : yL(v)} r={3} fill={s.color} stroke="#FFFFFF" strokeWidth={1.5} />
                })}
              </g>
            )}
            {xLabel && (
              <text x={padL} y={H - 4} fontSize="10.5" fill="#8A8375" className="num">
                {xLabel}
              </text>
            )}
            <text x={W - padR} y={H - 4} textAnchor="end" fontSize="10.5" fill="#8A8375" className="num">
              now
            </text>
          </svg>
        )}
      </div>
    </div>
  )
}

export function Sparkline({ values, color = '#14B8A6', height = 28, fill = true, className }: { values: number[]; color?: string; height?: number; fill?: boolean; className?: string }) {
  const [ref, { w }] = useSize<HTMLDivElement>()
  const vs = values.filter(isFinite)
  const lo = Math.min(...vs)
  const hi = Math.max(...vs)
  const n = Math.max(values.length, 2)
  const x = (i: number) => (i / (n - 1)) * w
  const y = (v: number) => height - 2 - ((v - lo) / (hi - lo || 1)) * (height - 4)
  const d = vs.length ? pathOf(values, (v) => v, x, y) : ''
  return (
    <div ref={ref} className={className} style={{ height }}>
      {w > 0 && d && (
        <svg width={w} height={height} className="block">
          {fill && <path d={`${d}L${x(values.length - 1)},${height}L0,${height}Z`} fill={color} opacity={0.08} />}
          <path d={d} fill="none" stroke={color} strokeWidth={1.25} />
        </svg>
      )}
    </div>
  )
}

/** Animated number that eases between values (keeps monospace width stable). */
export function useEased(target: number, ms = 450) {
  const [v, setV] = useState(target)
  const from = useRef(target)
  const raf = useRef(0)
  useEffect(() => {
    if (!isFinite(target)) {
      setV(target)
      return
    }
    const start = performance.now()
    const a = isFinite(from.current) ? from.current : target
    cancelAnimationFrame(raf.current)
    const loop = (t: number) => {
      const p = Math.min(1, (t - start) / ms)
      const e = 1 - (1 - p) ** 3
      const cur = a + (target - a) * e
      from.current = cur
      setV(cur)
      if (p < 1) raf.current = requestAnimationFrame(loop)
    }
    raf.current = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf.current)
  }, [target, ms])
  return v
}

export function Eased({ value, digits = 2, className }: { value: number; digits?: number; className?: string }): ReactNode {
  const v = useEased(value)
  return <span className={className}>{isFinite(v) ? v.toFixed(digits) : '—'}</span>
}
