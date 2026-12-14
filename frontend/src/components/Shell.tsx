import { useEffect, useState, type ReactNode } from 'react'
import { Activity, Clapperboard, Cpu, FileCheck2, LayoutDashboard, RotateCcw, ScanSearch, ShieldAlert, Terminal } from 'lucide-react'
import { useLive } from '../lib/store'
import { useUi, type Route } from '../lib/ui'
import { API_LABEL } from '../lib/api'
import { hms } from '../lib/format'
import { Badge, Button, cx, RubricTag, Switch, toneColor, type Tone } from './ui'
import { DemoDirector } from './DemoDirector'

const NAV: { route: Route; label: string; icon: typeof Activity; code: string }[] = [
  { route: '/', label: 'Digital Twin', icon: LayoutDashboard, code: '01' },
  { route: '/packets', label: 'Packet Inspector', icon: ScanSearch, code: '02' },
  { route: '/studio', label: 'Red-Team & Faults', icon: ShieldAlert, code: '03' },
  { route: '/hardware', label: 'Hardware & Protection', icon: Cpu, code: '04' },
  { route: '/evidence', label: 'Budgets & Evidence', icon: FileCheck2, code: '05' },
]

export function useConnection(): { label: string; tone: Tone; detail: string } {
  const { mode, transport, tick } = useLive()
  if (mode === 'connecting') return { label: 'CONNECTING', tone: 'mute', detail: `Probing ${API_LABEL}` }
  if (mode === 'fallback') return { label: 'LOCAL FALLBACK', tone: 'warn', detail: 'Backend :8000 unreachable — in-browser physics sim' }
  if (tick && !tick.brokerOnline) return { label: 'BROKER OFFLINE', tone: 'crit', detail: 'Backend live · MQTT broker down · edge buffering' }
  return { label: 'LIVE BACKEND', tone: 'ok', detail: transport === 'ws' ? 'ws /ws/live · ~1 Hz push' : 'REST poll /api/state · 1 Hz' }
}

function ConnectionPill() {
  const c = useConnection()
  const { lastFrameAt } = useLive()
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 250)
    return () => clearInterval(t)
  }, [])
  const age = lastFrameAt ? (now - lastFrameAt) / 1000 : NaN
  return (
    <div className="group relative flex h-8 items-center gap-2.5 rounded-[5px] border px-2.5" style={{ borderColor: toneColor[c.tone] + '55', background: toneColor[c.tone] + '0d' }}>
      <span className="relative inline-flex h-2 w-2">
        {c.tone !== 'mute' && <span className="absolute inset-0 animate-ping rounded-full opacity-50" style={{ background: toneColor[c.tone] }} />}
        <span className="relative h-2 w-2 rounded-full" style={{ background: toneColor[c.tone] }} />
      </span>
      <span className="font-mono text-[11px] font-semibold tracking-[0.08em]" style={{ color: toneColor[c.tone] }}>
        {c.label}
      </span>
      <span className="num hidden text-[10.5px] text-dim sm:inline">{isFinite(age) ? `${age.toFixed(1)}s` : '—'}</span>
      <div className="pointer-events-none absolute top-full right-0 z-50 mt-2 w-72 rounded-md border border-line-strong bg-raised p-3 opacity-0 shadow-2xl transition-opacity group-hover:opacity-100">
        <div className="label-caps mb-1">Data source</div>
        <div className="text-[12px] text-ink-2">{c.detail}</div>
        <div className="num mt-2 text-[10.5px] text-dim">endpoint · {API_LABEL}</div>
      </div>
    </div>
  )
}

function Clock() {
  const { tick } = useLive()
  return (
    <div className="hidden items-center gap-3 border-l border-line pl-4 lg:flex">
      <div>
        <div className="label-caps leading-none">Sim time</div>
        <div className="num mt-1 text-[13px] leading-none text-ink">{tick?.simTime ?? '--:--'}</div>
      </div>
      <div>
        <div className="label-caps leading-none">UTC frame</div>
        <div className="num mt-1 text-[13px] leading-none text-ink-2">{hms(tick?.timestamp)}</div>
      </div>
      {tick?.loadShedding && (
        <Badge tone="warn" dot>
          LOAD-SHEDDING
        </Badge>
      )}
    </div>
  )
}

function Logo() {
  return (
    <div className="flex items-center gap-2.5">
      <svg width="22" height="22" viewBox="0 0 32 32" aria-hidden>
        <circle cx="16" cy="16" r="6.5" fill="none" stroke="#1D4ED8" strokeWidth="2" />
        <circle cx="16" cy="16" r="1.8" fill="#12151C" />
        <path d="M16 2.5v5M16 24.5v5M2.5 16h5M24.5 16h5M6.4 6.4l3.4 3.4M22.2 22.2l3.4 3.4M6.4 25.6l3.4-3.4M22.2 9.8l3.4-3.4" stroke="#12151C" strokeWidth="1.6" strokeLinecap="round" opacity=".85" />
      </svg>
      <div className="leading-none">
        <div className="text-[13.5px] font-semibold tracking-[-0.01em] text-ink">
          SHAMS<span className="text-dim">-</span>Guard
        </div>
        <div className="mt-[3px] font-mono text-[10.5px] tracking-[0.14em] text-dim uppercase">Microgrid Mission Control</div>
      </div>
    </div>
  )
}

function ConsoleTicker() {
  const { log, frames } = useLive()
  const last = log[0]
  const tone: Record<string, string> = { info: 'text-ink-2', ok: 'text-ok', warn: 'text-warn', crit: 'text-crit' }
  return (
    <footer className="flex h-7 shrink-0 items-center gap-3 border-t border-line bg-sunken px-4 font-mono text-[10.5px]">
      <Terminal className="h-3 w-3 text-dim" />
      {last ? (
        <span key={last.id} className="slide-in flex min-w-0 items-center gap-2">
          <span className="text-faint">{hms(last.ts)}</span>
          <span className="text-dim">[{last.source}]</span>
          <span className={cx('truncate', tone[last.level])}>{last.text}</span>
        </span>
      ) : (
        <span className="text-dim">operator console idle</span>
      )}
      <span className="ml-auto hidden shrink-0 text-faint md:inline">frames {frames.toLocaleString()}</span>
      <span className="hidden shrink-0 text-faint md:inline">AI 411 · Delta University</span>
    </footer>
  )
}

export function Shell({ children }: { children: ReactNode }) {
  const { route, navigate, rubric, setRubric, setDirector } = useUi()
  const { reset, pending, tick } = useLive()
  const critical = tick?.alarms.filter((a) => a.severity === 'critical' && a.state === 'active').length ?? 0
  const deny = tick?.balance.physicsViolation

  return (
    <div className="flex h-full flex-col">
      <header className="relative z-40 flex h-12 shrink-0 items-center gap-4 border-b border-line bg-base/95 px-4 backdrop-blur">
        <Logo />
        <Clock />
        <div className="ml-auto flex items-center gap-2">
          {critical > 0 && (
            <Badge tone="crit" dot className="blink hidden md:inline-flex">
              {critical} CRITICAL
            </Badge>
          )}
          <ConnectionPill />
          <div className="mx-1 hidden h-5 w-px bg-line md:block" />
          <label className="hidden h-8 cursor-pointer items-center gap-2 rounded-[5px] border border-line px-2.5 text-[12px] text-mute hover:text-ink md:flex" title="Overlay rubric coverage tags on every panel">
            <span className={cx('font-medium', rubric && 'text-accent')}>Rubric Lens</span>
            <Switch on={rubric} onChange={setRubric} label="Rubric lens" />
          </label>
          <Button variant="outline" icon={<Clapperboard className="h-3.5 w-3.5" />} onClick={() => setDirector(true)}>
            <span className="hidden sm:inline">Demo Director</span>
          </Button>
          <Button variant="ghost" icon={<RotateCcw className="h-3.5 w-3.5" />} loading={pending.has('reset')} onClick={() => void reset()} title="POST /api/reset">
            <span className="hidden sm:inline">Reset</span>
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1">
        <nav className="flex w-14 shrink-0 flex-col border-r border-line bg-base py-3 xl:w-56">
          {NAV.map((n) => {
            const active = route === n.route
            const Icon = n.icon
            const alert = n.route === '/studio' && deny
            return (
              <button
                key={n.route}
                onClick={() => navigate(n.route)}
                className={cx(
                  'group relative mx-2 mb-0.5 flex h-9 items-center gap-3 rounded-[5px] px-2.5 text-left text-[12.5px] transition-colors',
                  active ? 'bg-raised text-ink' : 'text-mute hover:bg-black/[0.035] hover:text-ink-2',
                )}
                title={n.label}
              >
                {active && <span className="absolute top-2 bottom-2 left-[-8px] w-[2px] rounded-r bg-accent" />}
                <Icon className={cx('h-4 w-4 shrink-0', active ? 'text-accent' : 'text-dim group-hover:text-mute')} strokeWidth={1.75} />
                <span className="hidden truncate xl:inline">{n.label}</span>
                <span className="num ml-auto hidden text-[10px] text-faint xl:inline">{n.code}</span>
                {alert && <span className="absolute top-2 right-2 h-1.5 w-1.5 rounded-full bg-crit xl:static xl:ml-1" />}
              </button>
            )
          })}
          <div className="mt-auto hidden px-4 xl:block">
            <div className="rounded-md border border-line p-3">
              <div className="label-caps mb-2">Topology</div>
              {(['zA', 'zB', 'zC'] as const).map((z) => {
                const zone = tick?.zones[z]
                const tone: Tone = !zone ? 'mute' : zone.status === 'online' ? 'ok' : zone.status === 'offline' ? 'crit' : 'warn'
                return (
                  <div key={z} className="flex items-center justify-between py-1">
                    <span className="flex items-center gap-2 text-[11.5px] text-ink-2">
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: toneColor[tone] }} />
                      <span className="num text-dim">{z}</span>
                      {z === 'zA' ? 'Inverter' : z === 'zB' ? 'Meter' : 'PV field'}
                    </span>
                    <span className="num text-[10px] text-dim">{zone?.status ?? '—'}</span>
                  </div>
                )
              })}
            </div>
          </div>
        </nav>

        <main className="hairline-grid min-w-0 flex-1 overflow-y-auto">
          <div className="mx-auto max-w-[1680px] p-4 lg:p-5">{children}</div>
        </main>
      </div>
      <ConsoleTicker />
      <DemoDirector />
    </div>
  )
}

export function PageHeader({ code, title, sub, right, rubric }: { code: string; title: string; sub?: string; right?: ReactNode; rubric?: string }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-x-6 gap-y-2">
      <div className="min-w-0">
        <div className="num text-[10.5px] tracking-[0.14em] text-faint">{code}</div>
        <h1 className="mt-1 text-[19px] font-semibold tracking-[-0.015em] text-ink">{title}</h1>
        {sub && <p className="mt-1 max-w-3xl text-[12.5px] text-mute">{sub}</p>}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2">
        {rubric && <RubricTag tag={rubric} />}
        {right}
      </div>
    </div>
  )
}
