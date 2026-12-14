import { useEffect } from 'react'
import { ArrowRight, CloudSun, Moon, Play, ServerCrash, Sun, Swords, X } from 'lucide-react'
import { useLive } from '../lib/store'
import { useUi, type Route } from '../lib/ui'
import type { ScenarioName } from '../lib/types'
import { Badge, Button, cx, RubricTag } from './ui'
import { RUBRIC_CATEGORIES as R } from '../lib/rubric'
import { ESP32_INFERENCE_EST_US, usFmt } from '../lib/format'

// Times / outcomes below mirror backend/edge_twin.py Twin.scenario() exactly (1 tick = 1 s of sim time).
const SCENES: { name: ScenarioName; title: string; icon: typeof Sun; time: string; goTo: Route; rubric: string; beats: string[]; hero?: boolean }[] = [
  {
    name: 'nominal_day',
    title: 'Nominal Day',
    icon: Sun,
    time: '12:00',
    goTo: '/',
    rubric: R.architecture,
    beats: ['PV surplus (~1.7 kW) charges the bank; residual ≈ 0 kW', 'Three protocols healthy: MQTT/TLS · CoAP→MQTT · LoRaWAN', `TinyML NORMAL · ${usFmt(0.17)} µs host benchmark (ESP32 est. ~${ESP32_INFERENCE_EST_US} µs)`],
  },
  {
    name: 'load_shedding_night',
    title: 'Load-Shedding Night',
    icon: Moon,
    time: '21:40',
    goTo: '/',
    rubric: R.problem,
    beats: ['Grid out — village islanded; battery discharging 3.60 kW', 'LOAD_SHEDDING alarm raised; autonomy countdown & SoC trajectory', 'Thermal twin tracks the inverter under load'],
  },
  {
    name: 'climax_spoof_attack',
    title: 'Climax: Authenticated Meter Spoof',
    icon: Swords,
    time: '21:40',
    goTo: '/studio',
    rubric: R.security,
    hero: true,
    beats: [
      'Live run: reset → load_shedding → authenticated_spoof (opens Studio)',
      'Stolen zB_gw creds pass TLS · ACL · HMAC · seq; meter lies 0.90 kW vs 3.60 kW discharge',
      'Residual 2.45 kW > 3σ 0.45 kW → CONFIRMING 1/3 → 2/3 → zB_gw REVOKED on sample 3',
      'Physics-estimated load takes over — village power stays ON',
    ],
  },
  {
    name: 'broker_outage_recovery',
    title: 'Broker Outage → Backfill',
    icon: ServerCrash,
    time: '12:00',
    goTo: '/packets',
    rubric: R.security,
    beats: ['Broker killed — LWT_OFFLINE status frame; edge control keeps running', '8 telemetry rows buffered in the store-and-forward ring', 'Broker restored → all 8 records backfilled in seq order (backfilledCount = 8)'],
  },
  {
    name: 'dust_storm_soiling',
    title: 'Khamaseen Dust Storm',
    icon: CloudSun,
    time: '12:00',
    goTo: '/',
    rubric: R.architecture,
    beats: ['Soiling index 0.06 → 0.56', 'PV yield deficit vs clean-panel twin; PV_SOILING alarm', 'TinyML classifies PV_SOILING; wash scheduled'],
  },
]

export function DemoDirector() {
  const { director, setDirector, navigate } = useUi()
  const { scenario, climax, pending, mode } = useLive()

  useEffect(() => {
    const on = (e: KeyboardEvent) => e.key === 'Escape' && setDirector(false)
    window.addEventListener('keydown', on)
    return () => window.removeEventListener('keydown', on)
  }, [setDirector])

  return (
    <div className={cx('fixed inset-0 z-50', !director && 'pointer-events-none')} aria-hidden={!director}>
      <div className={cx('absolute inset-0 bg-black/50 transition-opacity duration-200', director ? 'opacity-100' : 'opacity-0')} onClick={() => setDirector(false)} />
      <aside
        className={cx(
          'absolute top-0 right-0 flex h-full w-full max-w-[440px] flex-col border-l border-line-strong bg-panel shadow-2xl transition-transform duration-250 ease-[cubic-bezier(.2,.8,.2,1)]',
          director ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <header className="flex h-12 shrink-0 items-center gap-3 border-b border-line px-4">
          <span className="num text-[10.5px] tracking-[0.14em] text-faint">DIRECTOR</span>
          <h2 className="text-[13px] font-medium">Seeded demo scenarios</h2>
          <Badge tone={mode === 'live' ? 'ok' : 'warn'} className="ml-auto">
            {mode === 'live' ? 'POST /api/demo/scenario' : 'LOCAL SIM'}
          </Badge>
          <button onClick={() => setDirector(false)} className="rounded p-1 text-dim hover:bg-white/[0.045] hover:text-ink" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </header>
        <div className="flex-1 space-y-2 overflow-y-auto p-3">
          <p className="px-1 pb-1 text-[12px] text-mute">Each preset is deterministic (fixed seed), so the professor sees the same story every run. Run, then follow the talk-track beats.</p>
          {SCENES.map((s, i) => {
            const Icon = s.icon
            const busy = pending.has(`scenario:${s.name}`) || (s.hero === true && pending.has('climax'))
            return (
              <div key={s.name} className={cx('rounded-md border p-3', s.hero ? 'border-crit/40 bg-crit/[0.04]' : 'border-line bg-sunken')}>
                <div className="flex items-center gap-2.5">
                  <span className="num text-[10.5px] text-faint">{String(i + 1).padStart(2, '0')}</span>
                  <Icon className={cx('h-4 w-4', s.hero ? 'text-crit' : 'text-mute')} strokeWidth={1.75} />
                  <span className="text-[13px] font-medium text-ink">{s.title}</span>
                  <span className="num ml-auto text-[10.5px] text-dim">T {s.time}</span>
                </div>
                <ul className="mt-2 space-y-1 pl-[30px]">
                  {s.beats.map((b) => (
                    <li key={b} className="flex gap-2 text-[11.5px] text-mute">
                      <span className="mt-[7px] h-px w-2 shrink-0 bg-faint" />
                      {b}
                    </li>
                  ))}
                </ul>
                <div className="mt-3 flex items-center gap-2 pl-[30px]">
                  <Button
                    size="sm"
                    variant={s.hero ? 'danger-solid' : 'accent'}
                    loading={busy}
                    icon={<Play className="h-3 w-3" />}
                    onClick={async () => {
                      if (s.hero) {
                        // show the live 3-sample confirmation instead of the pre-seeded (already revoked) end state
                        navigate(s.goTo)
                        setDirector(false)
                        await climax()
                        return
                      }
                      await scenario(s.name)
                      navigate(s.goTo)
                      setDirector(false)
                    }}
                  >
                    {s.hero ? 'Run live climax' : 'Run scenario'}
                  </Button>
                  {s.hero && (
                    <Button
                      size="sm"
                      variant="ghost"
                      loading={pending.has(`scenario:${s.name}`)}
                      title="POST /api/demo/scenario/climax_spoof_attack — seeds the end state (already revoked)"
                      onClick={async () => {
                        await scenario(s.name)
                        navigate(s.goTo)
                        setDirector(false)
                      }}
                    >
                      Seed end state
                    </Button>
                  )}
                  <span className="num text-[10px] text-faint">{s.name}</span>
                  <RubricTag tag={s.rubric} className="ml-auto" />
                </div>
              </div>
            )
          })}
        </div>
        <footer className="flex items-center gap-2 border-t border-line px-4 py-3 text-[11px] text-dim">
          <ArrowRight className="h-3 w-3" /> Esc to close · Reset in header restores nominal
        </footer>
      </aside>
    </div>
  )
}
