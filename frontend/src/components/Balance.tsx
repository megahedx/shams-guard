import { AlertOctagon, CheckCircle2 } from 'lucide-react'
import type { HistoryPoint, Tick } from '../lib/types'
import { f, signed } from '../lib/format'
import { Eased, Sparkline } from './charts'
import { Badge, cx, Panel } from './ui'

const COL = { pv: '#F59E0B', batt: '#14B8A6', load: '#D6CFC2', loss: '#8A8375', charge: '#0D9488' }

function Seg({ w, color, label, striped }: { w: number; color: string; label?: string; striped?: boolean }) {
  if (w <= 0.001) return null
  return (
    <div
      className="relative h-full overflow-hidden transition-[width] duration-500 ease-out first:rounded-l-[2px] last:rounded-r-[2px]"
      style={{
        width: `${w * 100}%`,
        background: striped ? `repeating-linear-gradient(135deg, ${color}55 0 4px, ${color}22 4px 8px)` : color,
        opacity: striped ? 1 : 0.85,
      }}
    >
      {label && w > 0.12 && <span className="absolute inset-0 flex items-center px-1.5 font-mono text-[10.5px] font-semibold text-[#FFFFFF]">{label}</span>}
    </div>
  )
}

export function BalancePanel({ tick, history, rubric }: { tick: Tick; history: HistoryPoint[]; rubric?: string }) {
  const b = tick.balance
  const sigma = b.sigmaThresholdKw || 0.45
  const viol = b.physicsViolation
  const charge = Math.max(0, -b.pBattKw)
  const discharge = Math.max(0, b.pBattKw)
  const supply = b.pPvKw + discharge
  const demand = b.pLoadReportedKw + b.pLossKw + charge
  const scale = Math.max(supply, demand, 1) * 1.08

  const R = 3 // gauge range ±kW
  const pos = (v: number) => 50 + (Math.max(-R, Math.min(R, v)) / R) * 50

  return (
    <Panel
      kicker="TWIN"
      title="Energy Conservation Balance"
      rubric={rubric}
      flash={viol}
      right={
        viol ? (
          <Badge tone="crit" dot className="blink">
            VIOLATION {b.violationDurationS}s
          </Badge>
        ) : (
          <Badge tone="ok" dot>
            CONSERVED
          </Badge>
        )
      }
    >
      {/* equation */}
      <div className="num flex flex-wrap items-baseline gap-x-2 gap-y-1 text-[12px]">
        <Term name="P_pv" v={b.pPvKw} color={COL.pv} />
        <Op>+</Op>
        <Term name="P_batt" v={b.pBattKw} color={COL.batt} />
        <Op>=</Op>
        <Term name="P_load" v={b.pLoadReportedKw} color={viol ? '#EF4444' : COL.load} />
        <Op>+</Op>
        <Term name="P_loss" v={b.pLossKw} color={COL.loss} />
      </div>

      {/* supply vs demand bars */}
      <div className="mt-4 space-y-1.5">
        {[
          { k: 'SUPPLY', total: supply, segs: [{ w: b.pPvKw, c: COL.pv, l: 'PV' }, { w: discharge, c: COL.batt, l: 'BATT' }] },
          {
            k: 'DEMAND',
            total: demand,
            segs: [
              { w: b.pLoadReportedKw, c: viol ? '#EF4444' : COL.load, l: 'LOAD' },
              { w: b.pLossKw, c: COL.loss, l: 'LOSS' },
              { w: charge, c: COL.charge, l: 'CHG', s: true },
            ],
          },
        ].map((row) => (
          <div key={row.k} className="flex items-center gap-3">
            <span className="label-caps w-14 shrink-0">{row.k}</span>
            <div className="relative flex h-4 flex-1 overflow-hidden rounded-[3px] bg-white/[0.045]">
              <div className="flex h-full" style={{ width: `${(row.total / scale) * 100}%` }}>
                {row.segs.map((s) => (
                  <Seg key={s.l} w={row.total > 0 ? s.w / row.total : 0} color={s.c} label={s.l} striped={'s' in s} />
                ))}
              </div>
            </div>
            <span className="num w-16 shrink-0 text-right text-[12px] text-ink">{f(row.total)} kW</span>
          </div>
        ))}
      </div>

      {/* residual gauge */}
      <div className="mt-5">
        <div className="flex items-baseline justify-between">
          <span className="label-caps">Residual · supply − demand</span>
          <span className={cx('num text-[22px] leading-none font-medium', viol ? 'text-crit' : Math.abs(b.residualKw) > sigma * 0.6 ? 'text-warn' : 'text-ok')}>
            {b.residualKw >= 0 ? '+' : '−'}
            <Eased value={Math.abs(b.residualKw)} />
            <span className="ml-1 text-[11px] text-dim">kW</span>
          </span>
        </div>
        <div className="relative mt-3 h-7">
          {/* track */}
          <div className="absolute inset-x-0 top-3 h-1 rounded-full bg-white/[0.065]" />
          {/* nominal 3σ window */}
          <div className="absolute top-2.5 h-2 rounded-[2px] bg-ok/20 ring-1 ring-ok/30" style={{ left: `${pos(-sigma)}%`, width: `${pos(sigma) - pos(-sigma)}%` }} />
          {/* violation zones */}
          <div className="absolute top-3 left-0 h-1 rounded-l-full" style={{ width: `${pos(-sigma)}%`, background: viol && b.residualKw < 0 ? '#EF4444' : 'rgba(239,68,68,0.18)' }} />
          <div className="absolute top-3 right-0 h-1 rounded-r-full" style={{ width: `${100 - pos(sigma)}%`, background: viol && b.residualKw > 0 ? '#EF4444' : 'rgba(239,68,68,0.18)' }} />
          {/* ticks */}
          {[-3, -2, -1, 0, 1, 2, 3].map((t) => (
            <div key={t} className="absolute top-5 -translate-x-1/2 text-center" style={{ left: `${pos(t)}%` }}>
              <div className="mx-auto h-1 w-px bg-white/20" />
              <div className="num mt-0.5 text-[10.5px] text-faint">{t === 0 ? '0' : signed(t, 0)}</div>
            </div>
          ))}
          {[-sigma, sigma].map((s) => (
            <div key={s} className="absolute top-0 -translate-x-1/2" style={{ left: `${pos(s)}%` }}>
              <div className="h-[18px] w-px bg-ok/70" />
            </div>
          ))}
          {/* needle */}
          <div className="absolute top-0.5 -translate-x-1/2 transition-[left] duration-500 ease-out" style={{ left: `${pos(b.residualKw)}%` }}>
            <div className={cx('h-5 w-[3px] rounded-full', viol ? 'bg-crit shadow-[0_0_12px_#EF4444]' : 'bg-ink')} />
          </div>
        </div>
        <div className="mt-4 flex items-center justify-between font-mono text-[10.5px] text-dim">
          <span>3σ threshold ±{f(sigma)} kW</span>
          <span>residual {signed(b.residualPct, 1)} %</span>
        </div>
      </div>

      <div className="mt-3 border-t border-line pt-3">
        <div className="mb-1 flex items-center justify-between">
          <span className="label-caps">Residual history · 120 frames</span>
          {viol ? (
            <span className="flex items-center gap-1 text-[11px] text-crit">
              <AlertOctagon className="h-3 w-3" /> meter disagrees with physics
            </span>
          ) : (
            <span className="flex items-center gap-1 text-[11px] text-dim">
              <CheckCircle2 className="h-3 w-3 text-ok" /> within 3σ
            </span>
          )}
        </div>
        <Sparkline values={history.map((h) => h.residualKw)} color={viol ? '#EF4444' : '#22C55E'} height={34} />
      </div>
    </Panel>
  )
}

function Term({ name, v, color }: { name: string; v: number; color: string }) {
  return (
    <span className="inline-flex items-baseline gap-1.5 rounded-[3px] border border-line bg-sunken px-2 py-1">
      <span className="text-[10px] text-dim">{name}</span>
      <span className="font-medium" style={{ color }}>
        <Eased value={v} />
      </span>
    </span>
  )
}
const Op = ({ children }: { children: string }) => <span className="text-[14px] text-faint">{children}</span>
