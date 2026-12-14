import { useState } from 'react'
import { Archive, Bell, BellOff, Check } from 'lucide-react'
import type { Alarm } from '../lib/types'
import { useLive } from '../lib/store'
import { hms } from '../lib/format'
import { Badge, Button, cx, Empty, Panel, RubricTag as RubricInline, Segmented, toneColor, type Tone } from './ui'

// ISA-18.2 priority mapping
export function priority(sev: string): { p: string; tone: Tone; rank: number } {
  switch (sev) {
    case 'critical':
      return { p: 'P1', tone: 'crit', rank: 0 }
    case 'high':
      return { p: 'P2', tone: 'warn', rank: 1 }
    case 'medium':
    case 'warning':
      return { p: 'P3', tone: 'solar', rank: 2 }
    default:
      return { p: 'P4', tone: 'mute', rank: 3 }
  }
}

const isShelved = (a: Alarm) => a.state === 'shelved'
const isAcked = (a: Alarm) => a.state === 'acked' || a.state === 'acknowledged'

export function AlarmStrip({ alarms, rubric, compact }: { alarms: Alarm[]; rubric?: string; compact?: boolean }) {
  const { ack, shelve, pending } = useLive()
  const [view, setView] = useState<'active' | 'shelved' | 'all'>('active')
  const sorted = [...alarms].sort((a, b) => priority(a.severity).rank - priority(b.severity).rank || +new Date(b.timestamp) - +new Date(a.timestamp))
  const active = sorted.filter((a) => !isShelved(a) && a.state !== 'cleared')
  const shelved = sorted.filter(isShelved)
  const list = view === 'active' ? active : view === 'shelved' ? shelved : sorted
  const unacked = active.filter((a) => !isAcked(a)).length
  const shown = compact ? list.slice(0, 4) : list

  return (
    <Panel
      kicker="ISA-18.2"
      title={
        <span className="flex items-center gap-2">
          Alarm Annunciator
          {unacked > 0 && (
            <Badge tone="crit" className="blink">
              {unacked} UNACK
            </Badge>
          )}
        </span>
      }
      rubric={rubric}
      bodyClass="p-0"
      right={
        <Segmented
          size="sm"
          value={view}
          onChange={setView}
          options={[
            { value: 'active', label: 'Active', count: active.length },
            { value: 'shelved', label: 'Shelved', count: shelved.length },
            { value: 'all', label: 'All', count: sorted.length },
          ]}
        />
      }
    >
      {shown.length === 0 ? (
        <Empty>
          <span className="flex items-center gap-2">
            <BellOff className="h-3.5 w-3.5" /> No {view === 'all' ? '' : view} alarms — system nominal
          </span>
        </Empty>
      ) : (
        <div className="divide-y divide-line">
          {shown.map((a) => {
            const pr = priority(a.severity)
            const acked = isAcked(a)
            const unackCrit = !acked && !isShelved(a) && pr.rank === 0
            return (
              <div key={a.id} className={cx('row-in grid grid-cols-[auto_1fr_auto] items-center gap-3 px-4 py-2.5 md:grid-cols-[auto_70px_44px_1fr_auto]', unackCrit && 'bg-crit/[0.05]')}>
                <div className="flex items-center gap-2">
                  <span className={cx('h-7 w-[3px] rounded-full', unackCrit && 'blink')} style={{ background: toneColor[pr.tone] }} />
                  <Badge tone={pr.tone}>{pr.p}</Badge>
                </div>
                <span className="num hidden text-[11px] text-dim md:block">{hms(a.timestamp)}</span>
                <span className="num hidden text-[11px] text-mute md:block">{a.zone}</span>
                <div className="min-w-0">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cx('truncate text-[12.5px] font-medium', acked || isShelved(a) ? 'text-ink-2' : 'text-ink')}>{a.title}</span>
                    <span className="num hidden shrink-0 text-[10px] text-faint lg:inline">{a.code}</span>
                  </div>
                  <div className="truncate font-mono text-[10.5px] text-dim">{a.detail}</div>
                </div>
                <div className="flex items-center gap-1.5">
                  {a.rubricTag && <RubricInline tag={a.rubricTag} />}
                  <Badge tone={acked ? 'mute' : isShelved(a) ? 'mute' : pr.tone}>{(a.state === 'acknowledged' ? 'ACKED' : a.state).toUpperCase()}</Badge>
                  {!acked && !isShelved(a) && (
                    <Button size="sm" variant="outline" icon={<Check className="h-3 w-3" />} loading={pending.has(`ack:${a.id}`)} onClick={() => void ack(a.id)}>
                      Ack
                    </Button>
                  )}
                  {!isShelved(a) && (
                    <Button size="sm" variant="ghost" icon={<Archive className="h-3 w-3" />} loading={pending.has(`shelve:${a.id}`)} onClick={() => void shelve(a.id)} title="Shelve (ISA-18.2 §11)">
                      <span className="hidden xl:inline">Shelve</span>
                    </Button>
                  )}
                </div>
              </div>
            )
          })}
          {compact && list.length > shown.length && (
            <div className="flex items-center gap-2 px-4 py-2 font-mono text-[10.5px] text-dim">
              <Bell className="h-3 w-3" /> +{list.length - shown.length} more in annunciator
            </div>
          )}
        </div>
      )}
    </Panel>
  )
}
