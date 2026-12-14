import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { Loader2 } from 'lucide-react'
import { useUi } from '../lib/ui'
import { rubricFor } from '../lib/rubric'

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ')

export type Tone = 'neutral' | 'accent' | 'ok' | 'warn' | 'crit' | 'mute' | 'solar'

const toneText: Record<Tone, string> = {
  neutral: 'text-ink-2',
  accent: 'text-accent',
  ok: 'text-ok',
  warn: 'text-warn',
  crit: 'text-crit',
  mute: 'text-dim',
  solar: 'text-solar',
}
const toneBadge: Record<Tone, string> = {
  neutral: 'border-line-strong text-ink-2 bg-white/[0.025]',
  accent: 'border-accent/30 text-accent bg-accent/[0.06]',
  ok: 'border-ok/30 text-ok bg-ok/[0.06]',
  warn: 'border-warn/35 text-warn bg-warn/[0.07]',
  crit: 'border-crit/45 text-crit bg-crit/[0.09]',
  mute: 'border-line text-dim bg-transparent',
  solar: 'border-solar/35 text-solar bg-solar/[0.06]',
}
export const toneColor: Record<Tone, string> = {
  neutral: '#B5AE9F',
  accent: '#14B8A6',
  ok: '#22C55E',
  warn: '#EAB308',
  crit: '#EF4444',
  mute: '#9AA8BA',
  solar: '#F59E0B',
}
export const textTone = (t: Tone) => toneText[t]

export function Badge({ tone = 'neutral', children, className, dot }: { tone?: Tone; children: ReactNode; className?: string; dot?: boolean }) {
  return (
    <span className={cx('inline-flex h-[18px] shrink-0 items-center gap-1.5 rounded-[3px] border px-1.5 font-mono text-[10px] font-medium leading-none tracking-wide whitespace-nowrap', toneBadge[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ background: toneColor[tone] }} />}
      {children}
    </span>
  )
}

export function StatusDot({ tone, pulse }: { tone: Tone; pulse?: boolean }) {
  return (
    <span className="relative inline-flex h-2 w-2">
      {pulse && <span className="absolute inset-0 animate-ping rounded-full opacity-60" style={{ background: toneColor[tone] }} />}
      <span className="relative h-2 w-2 rounded-full" style={{ background: toneColor[tone] }} />
    </span>
  )
}

export function RubricTag({ tag, className }: { tag: string; className?: string }) {
  const { rubric } = useUi()
  const cat = rubricFor(tag)
  if (!rubric || !cat) return null
  return (
    <span className={cx('slide-in inline-flex h-[18px] items-center gap-1 rounded-[3px] border border-dashed border-accent/50 bg-[#0f1a24] px-1.5 font-mono text-[10px] font-medium tracking-wide whitespace-nowrap text-accent', className)}>
      <span className="opacity-70">§</span>
      {cat}
    </span>
  )
}

export function Panel({
  title,
  kicker,
  rubric,
  right,
  children,
  className,
  bodyClass,
  flash,
}: {
  title?: ReactNode
  kicker?: string
  rubric?: string
  right?: ReactNode
  children: ReactNode
  className?: string
  bodyClass?: string
  flash?: boolean
}) {
  return (
    <section className={cx('relative flex min-w-0 flex-col rounded-md border border-line bg-panel', flash && 'crit-flash border-crit/60', className)}>
      {rubric && <RubricTag tag={rubric} className="absolute -top-[9px] right-3 z-10 bg-panel" />}
      {(title || right) && (
        <header className="flex min-h-10 items-center gap-3 border-b border-line px-4 py-2">
          <div className="flex min-w-0 items-baseline gap-2.5">
            {kicker && <span className="label-caps shrink-0 text-faint">{kicker}</span>}
            {title && <h2 className="truncate text-[13px] font-medium tracking-[-0.005em] text-ink">{title}</h2>}
          </div>
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {right}
          </div>
        </header>
      )}
      <div className={cx('min-h-0 flex-1', bodyClass ?? 'p-4')}>{children}</div>
    </section>
  )
}

export function Readout({
  label,
  value,
  unit,
  tone = 'neutral',
  sub,
  size = 'md',
  className,
}: {
  label: ReactNode
  value: ReactNode
  unit?: string
  tone?: Tone
  sub?: ReactNode
  size?: 'sm' | 'md' | 'lg' | 'xl'
  className?: string
}) {
  const sz = { sm: 'text-[15px]', md: 'text-[19px]', lg: 'text-[26px]', xl: 'text-[38px]' }[size]
  return (
    <div className={cx('min-w-0', className)}>
      <div className="label-caps truncate">{label}</div>
      <div className="mt-1 flex items-baseline gap-1">
        <span className={cx('num leading-none font-medium', sz, tone === 'neutral' ? 'text-ink' : toneText[tone])}>{value}</span>
        {unit && <span className="num text-[11px] text-dim">{unit}</span>}
      </div>
      {sub && <div className="mt-1 truncate font-mono text-[10.5px] text-dim">{sub}</div>}
    </div>
  )
}

type BtnVariant = 'ghost' | 'solid' | 'outline' | 'danger' | 'danger-solid' | 'accent'
export function Button({
  variant = 'outline',
  size = 'md',
  loading,
  icon,
  children,
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: 'sm' | 'md'; loading?: boolean; icon?: ReactNode }) {
  const v: Record<BtnVariant, string> = {
    ghost: 'border-transparent text-mute hover:text-ink hover:bg-white/[0.045]',
    outline: 'border-line-strong text-ink-2 hover:text-ink hover:border-white/25 hover:bg-white/[0.035]',
    solid: 'border-white/10 bg-raised text-ink hover:bg-[#1c2431]',
    accent: 'border-accent/40 bg-accent/[0.1] text-accent hover:bg-accent/[0.16]',
    danger: 'border-crit/40 text-crit hover:bg-crit/[0.08]',
    'danger-solid': 'border-crit bg-crit text-white hover:bg-[#e11d48]',
  }
  const s = size === 'sm' ? 'h-7 px-2.5 text-[12px] gap-1.5' : 'h-8 px-3 text-[12.5px] gap-2'
  return (
    <button
      {...rest}
      disabled={rest.disabled || loading}
      className={cx('inline-flex shrink-0 items-center justify-center rounded-[5px] border font-medium whitespace-nowrap transition-colors duration-150 disabled:opacity-45', v[variant], s, className)}
    >
      {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : icon}
      {children}
    </button>
  )
}

export function Switch({ on, onChange, disabled, tone = 'accent', label }: { on: boolean; onChange: (v: boolean) => void; disabled?: boolean; tone?: Tone; label?: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!on)}
      className={cx('relative inline-flex h-[18px] w-8 shrink-0 items-center rounded-full border transition-colors duration-150 disabled:opacity-40', on ? 'border-transparent' : 'border-line-strong bg-white/[0.045]')}
      style={on ? { background: toneColor[tone] } : undefined}
    >
      <span className={cx('absolute h-3 w-3 rounded-full transition-transform duration-150', on ? 'translate-x-[16px] bg-base' : 'translate-x-[2px] bg-mute')} />
    </button>
  )
}

export function Segmented<T extends string>({ value, options, onChange, size = 'md' }: { value: T; options: { value: T; label: ReactNode; count?: number }[]; onChange: (v: T) => void; size?: 'sm' | 'md' }) {
  return (
    <div className="inline-flex rounded-[5px] border border-line bg-sunken p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          onClick={() => onChange(o.value)}
          className={cx(
            'inline-flex items-center gap-1.5 rounded-[3px] font-medium transition-colors',
            size === 'sm' ? 'h-6 px-2 text-[11px]' : 'h-7 px-2.5 text-[12px]',
            value === o.value ? 'bg-raised text-ink shadow-[inset_0_0_0_1px_rgba(244,239,230,0.09)]' : 'text-dim hover:text-ink-2',
          )}
        >
          {o.label}
          {o.count != null && <span className="num text-[10px] text-dim">{o.count}</span>}
        </button>
      ))}
    </div>
  )
}

/** Thin horizontal meter (0..1) */
export function Meter({ value, tone = 'accent', className, marker }: { value: number; tone?: Tone; className?: string; marker?: number }) {
  const v = Math.max(0, Math.min(1, isFinite(value) ? value : 0))
  return (
    <div className={cx('relative h-1 w-full overflow-hidden rounded-full bg-white/[0.065]', className)}>
      <div className="absolute inset-y-0 left-0 rounded-full transition-[width] duration-500 ease-out" style={{ width: `${v * 100}%`, background: toneColor[tone] }} />
      {marker != null && <div className="absolute inset-y-[-2px] w-px bg-ink/70" style={{ left: `${Math.max(0, Math.min(1, marker)) * 100}%` }} />}
    </div>
  )
}

export function KV({ k, v, tone }: { k: ReactNode; v: ReactNode; tone?: Tone }) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/60 py-1.5 last:border-0">
      <span className="text-[11.5px] text-mute">{k}</span>
      <span className={cx('num text-right text-[12px]', tone ? toneText[tone] : 'text-ink')}>{v}</span>
    </div>
  )
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="flex h-full min-h-24 items-center justify-center font-mono text-[11px] text-dim">{children}</div>
}

export function SourceBadge({ live, label }: { live: boolean; label?: string }) {
  return live ? (
    <Badge tone="ok" dot>
      {label ?? 'LIVE'}
    </Badge>
  ) : (
    <Badge tone="warn" dot>
      LOCAL FALLBACK
    </Badge>
  )
}
