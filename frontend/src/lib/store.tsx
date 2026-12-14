// Live data layer: WebSocket (primary) → REST polling (secondary) → LOCAL FALLBACK sim.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { api, wsUrl } from './api'
import { LocalSim } from './sim'
import { deriveOutcome } from './attackOutcome'
import type { AttackType, FaultType, HistoryPoint, Packet, ScenarioName, Tick, ZoneCmd } from './types'

export type Mode = 'connecting' | 'live' | 'fallback'
export type Transport = 'ws' | 'poll' | 'sim' | 'none'

export interface LogEntry {
  id: number
  ts: string
  level: 'info' | 'ok' | 'warn' | 'crit'
  source: string
  text: string
}

export interface AttackOutcome {
  at: string
  verdict: string
  blocked: boolean | null
  brokerLog: string
  detail: string
  residualKw?: number
  /** tick timestamp at which the physics twin confirmed the violation (Stage 6 only) */
  revokedAt?: string
  raw: unknown
  source: 'live' | 'fallback'
}

interface Ctx {
  mode: Mode
  transport: Transport
  tick: Tick | null
  history: HistoryPoint[]
  packets: Packet[]
  log: LogEntry[]
  attackOutcomes: Partial<Record<AttackType, AttackOutcome>>
  pending: Set<string>
  lastFrameAt: number
  frames: number
  setFault: (f: FaultType, active: boolean) => Promise<void>
  attack: (a: AttackType) => Promise<void>
  reset: () => Promise<void>
  ack: (id: string) => Promise<void>
  shelve: (id: string) => Promise<void>
  zoneCmd: (cmd: ZoneCmd) => Promise<void>
  scenario: (n: ScenarioName) => Promise<void>
  /** Stage 6 live climax: reset → load_shedding → authenticated_spoof, so the 3-sample confirmation plays out live. */
  climax: () => Promise<void>
}

const LiveCtx = createContext<Ctx | null>(null)

export function useLive() {
  const c = useContext(LiveCtx)
  if (!c) throw new Error('useLive outside provider')
  return c
}

const PACKET_CAP = 600
const HISTORY_CAP = 120

function isTick(x: unknown): x is Tick {
  return typeof x === 'object' && x !== null && 'zones' in x && 'balance' in x
}

const pktNum = (id: string) => {
  const m = /(\d+)\s*$/.exec(id)
  return m ? Number(m[1]) : NaN
}

function pointFromTick(t: Tick, twin: number): HistoryPoint {
  return {
    t: t.timestamp,
    pPvKw: t.zones.zC.pPvKw,
    pBattKw: t.zones.zA.pBattKw,
    pLoadReportedKw: t.zones.zB.pLoadReportedKw,
    pLoadTrueKw: t.zones.zB.pLoadTrueKw,
    tInverterC: t.zones.zA.tInverterC,
    tInverterTwinC: twin,
    socPct: t.zones.zA.socPct,
    residualKw: t.balance.residualKw,
  }
}

export function LiveProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<Mode>('connecting')
  const [transport, setTransport] = useState<Transport>('none')
  const [tick, setTick] = useState<Tick | null>(null)
  const [history, setHistory] = useState<HistoryPoint[]>([])
  const [packets, setPackets] = useState<Packet[]>([])
  const [log, setLog] = useState<LogEntry[]>([])
  const [attackOutcomes, setAttackOutcomes] = useState<Partial<Record<AttackType, AttackOutcome>>>({})
  const [pending, setPending] = useState<Set<string>>(new Set())
  const [lastFrameAt, setLastFrameAt] = useState(0)
  const [frames, setFrames] = useState(0)

  const modeRef = useRef<Mode>('connecting')
  const simRef = useRef<LocalSim | null>(null)
  const seenPkt = useRef(new Set<string>())
  const logId = useRef(0)
  const lastTwin = useRef<number>(NaN)
  const lastTickRef = useRef<Tick | null>(null)
  const lastFrameRef = useRef(0)
  const maxPktRef = useRef<Partial<Record<'live' | 'fallback', number>>>({})
  const spoofPendingRef = useRef(false)

  const pushLog = useCallback((level: LogEntry['level'], source: string, text: string) => {
    setLog((l) => [{ id: ++logId.current, ts: new Date().toISOString(), level, source, text }, ...l].slice(0, 200))
  }, [])

  /** Backend restarts packet IDs (PKT-1…) on reset / scenario — drop the dedupe state with them. */
  const clearPackets = useCallback(() => {
    seenPkt.current = new Set()
    maxPktRef.current = {}
    setPackets([])
  }, [])

  const ingest = useCallback((raw: unknown, origin: 'live' | 'fallback') => {
    if (!isTick(raw)) return
    // tolerate partial frames by merging onto the previous one
    const prev = lastTickRef.current
    const t: Tick = prev
      ? { ...prev, ...raw, zones: { ...prev.zones, ...raw.zones }, balance: { ...prev.balance, ...raw.balance }, budgets: raw.budgets ?? prev.budgets }
      : raw
    t.alarms ??= []
    t.packets ??= []
    t.activeFaults ??= []
    t.activeAttacks ??= []
    lastTickRef.current = t
    setTick(t)
    lastFrameRef.current = Date.now()
    setLastFrameAt(lastFrameRef.current)
    setFrames((n) => n + 1)

    // detect a packet-ID restart (backend reset / scenario seeded elsewhere) → clear stale dedupe state
    const nums = t.packets.map((p) => (p && p.id ? pktNum(p.id) : NaN)).filter((n) => isFinite(n))
    if (nums.length) {
      const mx = Math.max(...nums)
      const prevMax = maxPktRef.current[origin]
      if (prevMax != null && mx < prevMax) {
        seenPkt.current = new Set()
        maxPktRef.current = {}
        setPackets([])
      }
      maxPktRef.current[origin] = mx
    }

    // Stage 6: upgrade the pending spoof outcome the moment the physics twin confirms + revokes
    if (spoofPendingRef.current && (t.balance.physicsViolation || t.zones.zB?.revoked)) {
      spoofPendingRef.current = false
      const d = deriveOutcome('authenticated_spoof', t, new Set())
      setAttackOutcomes((o) => {
        const cur = o.authenticated_spoof
        if (!cur || cur.blocked === true) return o
        return { ...o, authenticated_spoof: { ...cur, verdict: d.verdict, blocked: d.blocked, brokerLog: d.brokerLog || cur.brokerLog, detail: d.detail, residualKw: d.residualKw, revokedAt: t.timestamp } }
      })
      pushLog('crit', 'red-team', `authenticated_spoof → ${d.verdict}${d.brokerLog ? ' · ' + d.brokerLog : ''}`)
    }

    const fresh = t.packets.filter((p) => p && p.id && !seenPkt.current.has(origin + p.id))
    if (fresh.length) {
      fresh.forEach((p) => seenPkt.current.add(origin + p.id))
      if (seenPkt.current.size > 4000) seenPkt.current = new Set([...seenPkt.current].slice(-2000))
      setPackets((ps) => [...fresh.slice().reverse(), ...ps].slice(0, PACKET_CAP))
    }

    if (origin === 'fallback' && simRef.current) {
      setHistory([...simRef.current.history])
    } else {
      setHistory((h) => {
        const last = h[h.length - 1]
        if (last && last.t === t.timestamp) return h
        const next = [...h, pointFromTick(t, lastTwin.current)]
        return next.length > HISTORY_CAP ? next.slice(-HISTORY_CAP) : next
      })
    }
  }, [pushLog])

  // -------------------------------------------------------------- connection FSM
  useEffect(() => {
    let alive = true
    let ws: WebSocket | null = null
    let simTimer: number | undefined
    let pollTimer: number | undefined
    let retryTimer: number | undefined
    let histTimer: number | undefined
    let watchdog: number | undefined

    const setM = (m: Mode, tr: Transport) => {
      if (modeRef.current !== m) {
        if (m === 'live') pushLog('ok', 'link', `LIVE BACKEND connected via ${tr === 'ws' ? 'WebSocket /ws/live' : 'REST polling /api/state'}`)
        if (m === 'fallback') pushLog('warn', 'link', 'Backend unreachable — LOCAL FALLBACK simulation engaged')
      }
      modeRef.current = m
      setMode(m)
      setTransport(tr)
    }

    const refreshHistory = async () => {
      try {
        const h = await api.history()
        if (!alive || modeRef.current !== 'live' || !h.length) return
        const twin = h[h.length - 1]?.tInverterTwinC
        if (typeof twin === 'number') lastTwin.current = twin
        setHistory(h.slice(-HISTORY_CAP))
      } catch {
        /* history optional */
      }
    }

    const goLive = (tr: Transport) => {
      if (simTimer) {
        clearInterval(simTimer)
        simTimer = undefined
        lastTickRef.current = null
        setHistory([])
      }
      if (modeRef.current !== 'live') {
        setM('live', tr)
        void refreshHistory()
        clearInterval(histTimer)
        histTimer = window.setInterval(refreshHistory, 6000)
      } else setTransport(tr)
    }

    const startSim = () => {
      if (!alive || simTimer) return
      clearInterval(histTimer)
      simRef.current ??= new LocalSim()
      lastTickRef.current = null
      setM('fallback', 'sim')
      ingest(simRef.current.step(), 'fallback')
      simTimer = window.setInterval(() => simRef.current && ingest(simRef.current.step(), 'fallback'), 1000)
    }

    const tryPoll = async () => {
      try {
        const s = await api.state()
        if (!alive) return false
        if (isTick(s)) {
          const hist = (s as { history?: HistoryPoint[] }).history
          goLive('poll')
          ingest(s, 'live')
          if (Array.isArray(hist) && hist.length) setHistory(hist.slice(-HISTORY_CAP))
          return true
        }
      } catch {
        /* offline */
      }
      return false
    }

    const connect = () => {
      if (!alive) return
      try {
        ws = new WebSocket(wsUrl())
      } catch {
        ws = null
        void onDown()
        return
      }
      const openTimeout = window.setTimeout(() => ws?.close(), 3000)
      ws.onopen = () => clearTimeout(openTimeout)
      ws.onmessage = (ev) => {
        let msg: unknown
        try {
          msg = JSON.parse(ev.data as string)
        } catch {
          return
        }
        if (isTick(msg)) {
          clearInterval(pollTimer)
          pollTimer = undefined
          goLive('ws')
          ingest(msg, 'live')
        } else if (msg && typeof msg === 'object') {
          const m = msg as Record<string, unknown>
          const text = String(m.message ?? m.text ?? m.detail ?? m.event ?? m.type ?? 'event')
          pushLog(/(deny|spoof|fail|reject|violation|critical)/i.test(text) ? 'crit' : 'info', String(m.type ?? 'ws'), text)
        }
      }
      ws.onclose = () => {
        clearTimeout(openTimeout)
        ws = null
        void onDown()
      }
      ws.onerror = () => ws?.close()
    }

    const onDown = async () => {
      if (!alive) return
      // WS down: try REST polling before declaring the backend offline
      if (!pollTimer) {
        const ok = await tryPoll()
        if (ok) {
          pollTimer = window.setInterval(async () => {
            const ok2 = await tryPoll()
            if (!ok2) {
              clearInterval(pollTimer)
              pollTimer = undefined
              startSim()
            }
          }, 1000)
        } else startSim()
      }
      clearTimeout(retryTimer)
      retryTimer = window.setTimeout(connect, 4000)
    }

    // stale-frame watchdog: live but silent > 6 s → fall back
    watchdog = window.setInterval(() => {
      if (modeRef.current === 'live' && lastTickRef.current && Date.now() - lastFrameRef.current > 6000) {
        pushLog('warn', 'link', 'No frames for 6 s — backend stalled')
        ws?.close()
      }
    }, 2000)

    connect()
    return () => {
      alive = false
      ws?.close()
      clearInterval(simTimer)
      clearInterval(pollTimer)
      clearInterval(histTimer)
      clearInterval(watchdog)
      clearTimeout(retryTimer)
    }
  }, [ingest, pushLog])

  // -------------------------------------------------------------------- actions
  const withPending = useCallback(async (key: string, fn: () => Promise<void>) => {
    setPending((p) => new Set(p).add(key))
    try {
      await fn()
    } finally {
      setPending((p) => {
        const n = new Set(p)
        n.delete(key)
        return n
      })
    }
  }, [])

  const isLive = () => modeRef.current === 'live'
  const simStep = () => simRef.current && ingest(simRef.current.step(), 'fallback')

  const fail = (what: string, e: unknown) => pushLog('crit', 'api', `${what} failed: ${e instanceof Error ? e.message : String(e)}`)

  const setFault = useCallback(
    (f: FaultType, active: boolean) =>
      withPending(`fault:${f}`, async () => {
        if (isLive()) {
          try {
            await api.fault(f, active)
            pushLog(active ? 'warn' : 'ok', 'fault', `POST /api/faults/${f} {active:${active}}`)
          } catch (e) {
            fail(`fault ${f}`, e)
          }
        } else {
          simRef.current?.setFault(f, active)
          pushLog(active ? 'warn' : 'ok', 'fault', `[sim] ${f} → ${active ? 'ACTIVE' : 'cleared'}`)
          simStep()
        }
      }),
    [withPending, pushLog],
  )

  const attack = useCallback(
    (a: AttackType) =>
      withPending(`attack:${a}`, async () => {
        const at = new Date().toISOString()
        if (isLive()) {
          try {
            const seen = new Set((lastTickRef.current?.packets ?? []).map((p) => p.id))
            const r: unknown = await api.attack(a)
            let out: AttackOutcome
            if (isTick(r)) {
              const d = deriveOutcome(a, r, seen)
              out = { at, verdict: d.verdict, blocked: d.blocked, brokerLog: d.brokerLog, detail: d.detail, residualKw: d.residualKw, revokedAt: d.blocked && a === 'authenticated_spoof' ? r.timestamp : undefined, raw: { packet: d.packet, alarm: d.alarm }, source: 'live' }
              if (a === 'authenticated_spoof') spoofPendingRef.current = d.blocked !== true
            } else {
              out = { at, verdict: 'NO_VERDICT', blocked: null, brokerLog: '', detail: 'Backend response was not a tick frame — verdict unknown.', raw: r, source: 'live' }
            }
            setAttackOutcomes((o) => ({ ...o, [a]: out }))
            if (isTick(r)) ingest(r, 'live')
            pushLog('crit', 'red-team', `${a} → ${out.verdict}${out.brokerLog ? ' · ' + out.brokerLog : ''}`)
          } catch (e) {
            fail(`attack ${a}`, e)
          }
        } else if (simRef.current) {
          const r = simRef.current.attack(a)
          if (a === 'authenticated_spoof') spoofPendingRef.current = !r.blocked
          setAttackOutcomes((o) => ({ ...o, [a]: { at, verdict: r.verdict, blocked: r.blocked, brokerLog: r.brokerLog, detail: r.detail, residualKw: r.residualKw, raw: r, source: 'fallback' } }))
          pushLog('crit', 'red-team', `[sim] ${a} → ${r.verdict} · ${r.brokerLog}`)
          simStep()
        }
      }),
    [withPending, pushLog, ingest],
  )

  const reset = useCallback(
    () =>
      withPending('reset', async () => {
        setAttackOutcomes({})
        spoofPendingRef.current = false
        clearPackets()
        if (isLive()) {
          setHistory([])
          try {
            const r: unknown = await api.reset()
            // packet IDs restart at PKT-1 — drop anything that raced in before the reset landed
            clearPackets()
            setHistory([])
            lastTickRef.current = null
            if (isTick(r)) ingest(r, 'live')
            pushLog('ok', 'system', 'POST /api/reset — nominal state restored')
          } catch (e) {
            fail('reset', e)
          }
        } else {
          simRef.current?.resetAll()
          pushLog('ok', 'system', '[sim] reset — nominal state restored')
          simStep()
        }
      }),
    [withPending, pushLog, clearPackets, ingest],
  )

  const ack = useCallback(
    (id: string) =>
      withPending(`ack:${id}`, async () => {
        if (isLive()) {
          try {
            await api.ack(id)
            pushLog('info', 'alarm', `${id} acknowledged`)
          } catch (e) {
            fail(`ack ${id}`, e)
          }
        } else {
          simRef.current?.ack(id)
          pushLog('info', 'alarm', `[sim] ${id} acknowledged`)
          simStep()
        }
      }),
    [withPending, pushLog],
  )

  const shelve = useCallback(
    (id: string) =>
      withPending(`shelve:${id}`, async () => {
        if (isLive()) {
          try {
            await api.shelve(id)
            pushLog('info', 'alarm', `${id} shelved`)
          } catch (e) {
            fail(`shelve ${id}`, e)
          }
        } else {
          simRef.current?.shelve(id)
          pushLog('info', 'alarm', `[sim] ${id} shelved`)
          simStep()
        }
      }),
    [withPending, pushLog],
  )

  const zoneCmd = useCallback(
    (cmd: ZoneCmd) =>
      withPending('cmd', async () => {
        if (isLive()) {
          try {
            await api.zoneCmd(cmd)
            pushLog('info', 'operator', `POST /api/zones/zA/cmd ${JSON.stringify(cmd)}`)
          } catch (e) {
            fail('zone command', e)
          }
        } else {
          simRef.current?.command(cmd)
          pushLog('info', 'operator', `[sim] zA cmd ${JSON.stringify(cmd)}`)
          simStep()
        }
      }),
    [withPending, pushLog],
  )

  const scenario = useCallback(
    (n: ScenarioName) =>
      withPending(`scenario:${n}`, async () => {
        setAttackOutcomes({})
        spoofPendingRef.current = false
        clearPackets()
        if (isLive()) {
          setHistory([])
          try {
            const r: unknown = await api.scenario(n)
            clearPackets()
            setHistory([])
            lastTickRef.current = null
            if (isTick(r)) ingest(r, 'live')
            pushLog('ok', 'director', `POST /api/demo/scenario/${n}`)
          } catch (e) {
            fail(`scenario ${n}`, e)
          }
        } else if (simRef.current) {
          simRef.current.scenario(n)
          lastTickRef.current = null
          pushLog('ok', 'director', `[sim] scenario ${n} seeded`)
          simStep()
        }
      }),
    [withPending, pushLog, clearPackets, ingest],
  )

  const climax = useCallback(
    () =>
      withPending('climax', async () => {
        pushLog('info', 'red-team', 'Stage 6 re-arm: reset → load_shedding → authenticated_spoof')
        await reset()
        await setFault('load_shedding', true)
        await attack('authenticated_spoof')
      }),
    [withPending, pushLog, reset, setFault, attack],
  )

  const value = useMemo<Ctx>(
    () => ({ mode, transport, tick, history, packets, log, attackOutcomes, pending, lastFrameAt, frames, setFault, attack, reset, ack, shelve, zoneCmd, scenario, climax }),
    [mode, transport, tick, history, packets, log, attackOutcomes, pending, lastFrameAt, frames, setFault, attack, reset, ack, shelve, zoneCmd, scenario, climax],
  )
  return <LiveCtx.Provider value={value}>{children}</LiveCtx.Provider>
}
