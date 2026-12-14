// Custom SVG ESP32 circuit & protection schematic. Each lane is hover/click-selectable.
import type { ReactNode } from 'react'

const MUTE = '#B5AE9F'
const DIM = '#9C9586'
const FAINT = '#8A8375'
const ACC = '#14B8A6'
const INK = '#F4EFE6'
const SUNK = '#0F0E0B'

export type PinId = '34' | '35' | '32' | '33' | '4' | '14' | '26' | '27' | '25' | '13' | '21' | '22'

const font = { fontFamily: 'var(--font-mono)' }

function zig(len: number) {
  const lead = Math.max(2, (len - 36) / 2)
  const s = (len - 2 * lead) / 6
  return `h${lead} l${s / 2},-5 l${s},10 l${s},-10 l${s},10 l${s},-10 l${s},10 l${s / 2},-5 h${lead}`
}
const RH = ({ x, y, len = 56, label, c }: { x: number; y: number; len?: number; label?: string; c: string }) => (
  <g>
    <path d={`M${x},${y} ${zig(len)}`} fill="none" stroke={c} strokeWidth={1.25} strokeLinejoin="round" />
    {label && (
      <text x={x + len / 2} y={y - 10} textAnchor="middle" fontSize={11} fill={DIM} style={font}>
        {label}
      </text>
    )}
  </g>
)
const RV = ({ x, y, len = 40, label, c, arrow }: { x: number; y: number; len?: number; label?: string; c: string; arrow?: 'T' | 'L' }) => {
  const lead = Math.max(2, (len - 36) / 2)
  const st = (len - 2 * lead) / 6
  const d = `M${x},${y} v${lead} l-5,${st / 2} l10,${st} l-10,${st} l10,${st} l-10,${st} l10,${st} l-5,${st / 2} v${lead}`
  return (
    <g>
      <path d={d} fill="none" stroke={c} strokeWidth={1.25} strokeLinejoin="round" />
      {arrow === 'T' && <path d={`M${x - 11},${y + len - 6} l22,-26 h5`} stroke={c} fill="none" strokeWidth={1} />}
      {arrow === 'L' && (
        <g stroke={c} strokeWidth={1} fill="none">
          <path d={`M${x - 22},${y + 6} l9,7 m-3,-0.5 l3,0.5 l-0.5,-3`} />
          <path d={`M${x - 22},${y + 16} l9,7 m-3,-0.5 l3,0.5 l-0.5,-3`} />
        </g>
      )}
      {label && (
        <text x={x + 10} y={y + len / 2 + 3} fontSize={11} fill={DIM} style={font}>
          {label}
        </text>
      )}
    </g>
  )
}
const Gnd = ({ x, y, c }: { x: number; y: number; c: string }) => <path d={`M${x - 7},${y} h14 M${x - 4.5},${y + 3.5} h9 M${x - 2},${y + 7} h4`} stroke={c} strokeWidth={1.25} />
const Cap = ({ x, y, len = 40, label, c }: { x: number; y: number; len?: number; label?: string; c: string }) => {
  const mid = y + len / 2
  return (
    <g stroke={c} strokeWidth={1.25}>
      <path d={`M${x},${y} V${mid - 3} M${x - 8},${mid - 3} h16 M${x - 8},${mid + 3} h16 M${x},${mid + 3} V${y + len}`} fill="none" />
      {label && (
        <text x={x + 11} y={mid + 3} fontSize={11} fill={DIM} stroke="none" style={font}>
          {label}
        </text>
      )}
    </g>
  )
}
/** vertical diode, cathode at top (y), anode at bottom */
const DV = ({ x, y, len = 40, label, c, tvs }: { x: number; y: number; len?: number; label?: string; c: string; tvs?: boolean }) => {
  const mid = y + len / 2
  return (
    <g stroke={c} strokeWidth={1.25} fill="none">
      <path d={`M${x},${y} V${mid - 5} M${x},${mid + 5} V${y + len}`} />
      <path d={`M${x - 6},${mid + 5} h12 l-6,-10 z`} fill={c} fillOpacity={0.15} />
      <path d={tvs ? `M${x - 8},${mid - 7} l2,2 h12 l2,2` : `M${x - 6},${mid - 5} h12`} />
      {label && (
        <text x={x + 11} y={mid + 3} fontSize={11} fill={DIM} stroke="none" style={font}>
          {label}
        </text>
      )}
    </g>
  )
}
const Dot = ({ x, y, c }: { x: number; y: number; c: string }) => <circle cx={x} cy={y} r={2.5} fill={c} />
const W = ({ d, c }: { d: string; c: string }) => <path d={d} fill="none" stroke={c} strokeWidth={1.25} strokeLinejoin="round" />
const Box = ({ x, y, w, h, title, sub, c }: { x: number; y: number; w: number; h: number; title: string; sub?: string; c: string }) => (
  <g>
    <rect x={x} y={y} width={w} height={h} rx={3} fill={SUNK} stroke={c} strokeWidth={1.25} />
    <text x={x + w / 2} y={y + h / 2 + (sub ? -2 : 3.5)} textAnchor="middle" fontSize={10} fill={INK} style={font} fontWeight={600}>
      {title}
    </text>
    {sub && (
      <text x={x + w / 2} y={y + h / 2 + 11} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
        {sub}
      </text>
    )}
  </g>
)
const Rail = ({ x, y, label, c }: { x: number; y: number; label: string; c: string }) => (
  <g>
    <path d={`M${x - 7},${y} h14`} stroke={c} strokeWidth={1.5} />
    <text x={x} y={y - 5} textAnchor="middle" fontSize={10.5} fill={MUTE} style={font}>
      {label}
    </text>
  </g>
)
const Term = ({ x, y, label, c, anchor = 'end' }: { x: number; y: number; label: string; c: string; anchor?: 'start' | 'end' }) => (
  <g>
    <circle cx={x} cy={y} r={4} fill={SUNK} stroke={c} strokeWidth={1.25} />
    <text x={anchor === 'end' ? x - 8 : x + 8} y={y + 3.5} textAnchor={anchor} fontSize={11} fill={MUTE} style={font}>
      {label}
    </text>
  </g>
)
const Opto = ({ x, y, c, label }: { x: number; y: number; c: string; label: string }) => (
  <g>
    <rect x={x} y={y - 20} width={58} height={40} rx={3} fill={SUNK} stroke={c} strokeWidth={1.25} strokeDasharray="3 2" />
    <path d={`M${x + 14},${y - 6} l6,10 l6,-10 z M${x + 14},${y + 4} h12`} stroke={c} fill="none" strokeWidth={1.1} />
    <path d={`M${x + 28},${y - 2} l6,0 m-2,-2 l2,2 l-2,2`} stroke={c} fill="none" strokeWidth={1} />
    <path d={`M${x + 42},${y - 10} v20 M${x + 42},${y - 4} l8,-6 M${x + 42},${y + 4} l8,6`} stroke={c} fill="none" strokeWidth={1.1} />
    <text x={x + 29} y={y + 32} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
      {label}
    </text>
  </g>
)
const Coil = ({ x, y, c, label }: { x: number; y: number; c: string; label: string }) => (
  <g>
    <rect x={x} y={y - 11} width={46} height={22} fill={SUNK} stroke={c} strokeWidth={1.25} />
    <path d={`M${x},${y + 11} l46,-22`} stroke={c} strokeWidth={1} />
    {/* flyback across coil */}
    <path d={`M${x},${y - 11} v-14 h${46 / 2 - 6}`} stroke={c} fill="none" strokeWidth={1.1} />
    <path d={`M${x + 46},${y - 11} v-14 h${-(46 / 2 - 6)}`} stroke={c} fill="none" strokeWidth={1.1} />
    <path d={`M${x + 17},${y - 31} v12 l10,-6 z M${x + 27},${y - 31} v12`} stroke={c} fill={c} fillOpacity={0.15} strokeWidth={1.1} />
    <text x={x + 23} y={y - 36} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
      1N4007
    </text>
    <text x={x + 23} y={y + 24} textAnchor="middle" fontSize={10.5} fill={MUTE} style={font}>
      {label}
    </text>
  </g>
)

interface LaneProps {
  id: PinId
  sel: PinId | null
  hover: PinId | null
  onSel: (p: PinId) => void
  onHover: (p: PinId | null) => void
  children: (c: string) => ReactNode
  hit: { x: number; y: number; w: number; h: number }
}
function Lane({ id, sel, hover, onSel, onHover, children, hit }: LaneProps) {
  const on = sel === id || hover === id
  const c = on ? ACC : MUTE
  return (
    <g onClick={() => onSel(id)} onMouseEnter={() => onHover(id)} onMouseLeave={() => onHover(null)} className="cursor-pointer" opacity={sel && sel !== id && hover !== id ? 0.5 : 1}>
      <rect {...hit} fill={on ? 'rgba(56,189,248,0.04)' : 'transparent'} rx={4} />
      {children(c)}
    </g>
  )
}

const LEFT: { id: PinId; y: number; fn: string }[] = [
  { id: '34', y: 112, fn: 'ADC1_CH6' },
  { id: '35', y: 200, fn: 'ADC1_CH7' },
  { id: '32', y: 288, fn: 'ADC1_CH4' },
  { id: '33', y: 370, fn: 'ADC1_CH5' },
  { id: '4', y: 450, fn: '1-WIRE' },
  { id: '14', y: 530, fn: 'IRQ · NC' },
]
const RIGHT: { id: PinId; y: number; fn: string }[] = [
  { id: '26', y: 128, fn: 'OUT · K1' },
  { id: '27', y: 232, fn: 'OUT · K2' },
  { id: '25', y: 336, fn: 'LEDC PWM' },
  { id: '21', y: 432, fn: 'I²C SDA' },
  { id: '22', y: 472, fn: 'I²C SCL' },
  { id: '13', y: 536, fn: 'OUT · BUZZER' },
]

export function CircuitSchematic({ sel, hover, onSel, onHover }: { sel: PinId | null; hover: PinId | null; onSel: (p: PinId) => void; onHover: (p: PinId | null) => void }) {
  const L = { sel, hover, onSel, onHover }
  const X0 = 470
  const X1 = 690
  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
    <svg viewBox="0 0 1160 668" className="block h-auto w-full min-w-[880px] select-none" role="img" aria-label="ESP32 protection schematic">
      {/* ESP32 module */}
      <rect x={X0} y={70} width={X1 - X0} height={500} rx={6} fill="#181612" stroke="rgba(244,239,230,0.18)" strokeWidth={1} />
      <rect x={X0 + 46} y={78} width={X1 - X0 - 58} height={22} rx={2} fill="none" stroke="rgba(244,239,230,0.12)" strokeDasharray="3 3" />
      <text x={X0 + 46 + (X1 - X0 - 58) / 2} y={92.5} textAnchor="middle" fontSize={9.5} fill={FAINT} style={font}>
        PCB ANTENNA · KEEP-OUT
      </text>
      <g transform={`translate(${(X0 + X1) / 2 - 4},330) rotate(-90)`}>
        <text x={0} y={0} textAnchor="middle" fontSize={13} fill={INK} fontWeight={600} style={font} letterSpacing=".04em">
          ESP32-WROOM-32E
        </text>
        <text x={0} y={16} textAnchor="middle" fontSize={11} fill={DIM} style={font}>
          240 MHz · 4 MB · Wi-Fi · TinyML INT8
        </text>
      </g>
      <rect x={X0 + 14} y={104} width={8} height={280} rx={1} fill="rgba(20,184,166,0.16)" />
      <text x={X0 + 18} y={244} textAnchor="middle" fontSize={10} fill={ACC} style={font} transform={`rotate(-90 ${X0 + 18} 244)`}>
        ADC1 only
      </text>
      {[...LEFT.map((p) => ({ ...p, side: 'L' as const })), ...RIGHT.map((p) => ({ ...p, side: 'R' as const }))].map((p) => {
        const on = sel === p.id || hover === p.id
        const x = p.side === 'L' ? X0 : X1
        return (
          <g key={p.id} onClick={() => onSel(p.id)} onMouseEnter={() => onHover(p.id)} onMouseLeave={() => onHover(null)} className="cursor-pointer">
            <rect x={x - 5} y={p.y - 5} width={10} height={10} rx={1.5} fill={on ? ACC : '#24211B'} stroke={on ? ACC : 'rgba(244,239,230,0.25)'} />
            <text x={p.side === 'L' ? x + 30 : x - 12} y={p.y - 1} textAnchor={p.side === 'L' ? 'start' : 'end'} fontSize={10.5} fill={on ? ACC : INK} fontWeight={600} style={font}>
              GPIO{p.id}
            </text>
            <text x={p.side === 'L' ? x + 30 : x - 12} y={p.y + 11} textAnchor={p.side === 'L' ? 'start' : 'end'} fontSize={10.5} fill={DIM} style={font}>
              {p.fn}
            </text>
          </g>
        )
      })}
      <text x={(X0 + X1) / 2} y={562} textAnchor="middle" fontSize={10.5} fill={FAINT} style={font}>
        3V3 · GND · EN · BOOT
      </text>

      {/* ---------------- GPIO34: battery voltage divider + RC + TVS */}
      <Lane id="34" {...L} hit={{ x: 10, y: 64, w: 455, h: 80 }}>
        {(c) => (
          <>
            <Term x={40} y={112} label="" c={c} />
            <text x={16} y={92} fontSize={10.5} fill={MUTE} style={font}>
              BATT+ 48–60V
            </text>
            <W d="M44,112 H102" c={c} />
            <RH x={102} y={112} len={56} label="R1 100k" c={c} />
            <W d="M158,112 H330" c={c} />
            <Dot x={190} y={112} c={c} />
            <RV x={190} y={112} len={30} c={c} />
            <Gnd x={190} y={142} c={c} />
            <text x={200} y={133} fontSize={10.5} fill={DIM} style={font}>
              R2 5k6
            </text>
            <Dot x={274} y={112} c={c} />
            <Cap x={274} y={112} len={30} c={c} />
            <Gnd x={274} y={142} c={c} />
            <text x={286} y={133} fontSize={10.5} fill={DIM} style={font}>
              100n
            </text>
            <Dot x={346} y={112} c={c} />
            <W d="M330,112 H470" c={c} />
            <DV x={346} y={112} len={30} c={c} tvs />
            <Gnd x={346} y={142} c={c} />
            <text x={358} y={133} fontSize={10.5} fill={DIM} style={font}>
              TVS 3V3
            </text>
          </>
        )}
      </Lane>

      {/* ---------------- GPIO35: ACS758 Hall current */}
      <Lane id="35" {...L} hit={{ x: 10, y: 152, w: 455, h: 82 }}>
        {(c) => (
          <>
            <Box x={16} y={180} w={122} h={40} title="ACS758" sub="±100 A · 20 mV/A" c={c} />
            <path d="M16,228 h122" stroke={c} strokeWidth={3} opacity={0.5} />
            <text x={77} y={240} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
              busbar I_batt
            </text>
            <W d="M138,200 H156" c={c} />
            <RH x={156} y={200} len={50} label="10k" c={c} />
            <W d="M206,200 H470" c={c} />
            <Dot x={230} y={200} c={c} />
            <RV x={230} y={200} len={28} c={c} />
            <Gnd x={230} y={228} c={c} />
            <text x={238} y={220} fontSize={11} fill={DIM} style={font}>
              20k
            </text>
            <Dot x={300} y={200} c={c} />
            <Cap x={300} y={200} len={28} c={c} />
            <Gnd x={300} y={228} c={c} />
            <text x={310} y={220} fontSize={11} fill={DIM} style={font}>
              10n · 5V→3V3 scale
            </text>
          </>
        )}
      </Lane>

      {/* ---------------- GPIO32: NTC */}
      <Lane id="32" {...L} hit={{ x: 10, y: 244, w: 455, h: 82 }}>
        {(c) => (
          <>
            <Rail x={40} y={270} label="3V3" c={c} />
            <W d="M40,270 V288 H80" c={c} />
            <RH x={80} y={288} len={56} label="10k 1%" c={c} />
            <W d="M136,288 H470" c={c} />
            <Dot x={180} y={288} c={c} />
            <RV x={180} y={288} len={30} c={c} arrow="T" />
            <Gnd x={180} y={318} c={c} />
            <text x={192} y={310} fontSize={11} fill={DIM} style={font}>
              NTC 10k β3950
            </text>
            <Dot x={300} y={288} c={c} />
            <Cap x={300} y={288} len={30} c={c} />
            <Gnd x={300} y={318} c={c} />
            <text x={310} y={310} fontSize={11} fill={DIM} style={font}>
              100n · heatsink
            </text>
          </>
        )}
      </Lane>

      {/* ---------------- GPIO33: LDR */}
      <Lane id="33" {...L} hit={{ x: 10, y: 330, w: 455, h: 78 }}>
        {(c) => (
          <>
            <Rail x={40} y={352} label="3V3" c={c} />
            <W d="M40,352 V370 H80" c={c} />
            <RH x={80} y={370} len={56} label="10k" c={c} />
            <W d="M136,370 H470" c={c} />
            <Dot x={200} y={370} c={c} />
            <RV x={200} y={370} len={30} c={c} arrow="L" />
            <Gnd x={200} y={400} c={c} />
            <text x={212} y={392} fontSize={11} fill={DIM} style={font}>
              LDR GL5528
            </text>
          </>
        )}
      </Lane>

      {/* ---------------- GPIO4: DHT22 */}
      <Lane id="4" {...L} hit={{ x: 10, y: 414, w: 455, h: 72 }}>
        {(c) => (
          <>
            <Box x={22} y={432} w={92} h={36} title="DHT22" sub="T / RH" c={c} />
            <W d="M114,450 H470" c={c} />
            <Rail x={220} y={418} label="" c={c} />
            <text x={232} y={421} fontSize={10.5} fill={MUTE} style={font}>
              3V3
            </text>
            <RV x={220} y={418} len={32} c={c} />
            <Dot x={220} y={450} c={c} />
            <text x={230} y={438} fontSize={11} fill={DIM} style={font}>
              4k7 pull-up
            </text>
          </>
        )}
      </Lane>

      {/* ---------------- GPIO14: E-stop */}
      <Lane id="14" {...L} hit={{ x: 10, y: 492, w: 455, h: 80 }}>
        {(c) => (
          <>
            <Gnd x={40} y={548} c={c} />
            <W d="M40,548 V530 H62" c={c} />
            {/* NC pushbutton */}
            <circle cx={64} cy={530} r={2} fill={c} />
            <circle cx={100} cy={530} r={2} fill={c} />
            <path d="M64,527 H100 M82,527 V512 M74,512 H90" stroke={c} strokeWidth={1.25} />
            <text x={82} y={505} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
              E-STOP NC
            </text>
            <W d="M102,530 H140" c={c} />
            <RH x={140} y={530} len={50} label="1k" c={c} />
            <W d="M190,530 H470" c={c} />
            <Rail x={240} y={500} label="" c={c} />
            <RV x={240} y={500} len={30} c={c} />
            <Dot x={240} y={530} c={c} />
            <text x={250} y={517} fontSize={11} fill={DIM} style={font}>
              10k
            </text>
            <Dot x={320} y={530} c={c} />
            <Cap x={320} y={530} len={28} c={c} />
            <Gnd x={320} y={558} c={c} />
            <text x={330} y={550} fontSize={11} fill={DIM} style={font}>
              100n debounce
            </text>
          </>
        )}
      </Lane>

      {/* ---------------- GPIO26 / 27: opto relays + flyback */}
      {(
        [
          { id: '26' as PinId, y: 128, k: 'K1 · load feeder' },
          { id: '27' as PinId, y: 232, k: 'K2 · charge path' },
        ] as const
      ).map((r) => (
        <Lane key={r.id} id={r.id} {...L} hit={{ x: 695, y: r.y - 52, w: 455, h: 96 }}>
          {(c) => (
            <>
              <W d={`M690,${r.y} H720`} c={c} />
              <RH x={720} y={r.y} len={50} label="1k" c={c} />
              <W d={`M770,${r.y} H800`} c={c} />
              <Opto x={800} y={r.y} c={c} label="PC817" />
              <W d={`M858,${r.y} H930`} c={c} />
              <Coil x={930} y={r.y} c={c} label={r.k} />
              <W d={`M976,${r.y} H1030`} c={c} />
              <Term x={1034} y={r.y} label="+12 V" c={c} anchor="start" />
            </>
          )}
        </Lane>
      ))}

      {/* ---------------- GPIO25: PWM fan */}
      <Lane id="25" {...L} hit={{ x: 695, y: 290, w: 455, h: 92 }}>
        {(c) => (
          <>
            <W d="M690,336 H720" c={c} />
            <RH x={720} y={336} len={50} label="100Ω" c={c} />
            <W d="M770,336 H830" c={c} />
            <Dot x={790} y={336} c={c} />
            <RV x={790} y={336} len={30} c={c} />
            <Gnd x={790} y={366} c={c} />
            <text x={798} y={360} fontSize={11} fill={DIM} style={font}>
              10k
            </text>
            <Box x={830} y={318} w={70} h={36} title="AO3400" sub="N-MOSFET" c={c} />
            <W d="M900,336 H940" c={c} />
            <circle cx={958} cy={336} r={16} fill={SUNK} stroke={c} strokeWidth={1.25} />
            <text x={958} y={340} textAnchor="middle" fontSize={11} fill={INK} style={font}>
              M
            </text>
            <text x={958} y={366} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
              fan 12 V · SS14 flyback
            </text>
            <W d="M974,336 H1030" c={c} />
            <Term x={1034} y={336} label="+12 V" c={c} anchor="start" />
          </>
        )}
      </Lane>

      {/* ---------------- GPIO21/22: OLED I2C */}
      {(
        [
          { id: '21' as PinId, y: 432, px: 760 },
          { id: '22' as PinId, y: 472, px: 800 },
        ] as const
      ).map((r) => (
        <Lane key={r.id} id={r.id} {...L} hit={{ x: 695, y: r.y - 22, w: 250, h: 40 }}>
          {(c) => (
            <>
              <W d={`M690,${r.y} H930`} c={c} />
              <Dot x={r.px} y={r.y} c={c} />
              <RV x={r.px} y={402} len={r.y - 402} c={c} />
            </>
          )}
        </Lane>
      ))}
      <Rail x={780} y={402} label="3V3 · 4k7 ×2" c={MUTE} />
      <path d="M760,402 H800" stroke={MUTE} strokeWidth={1.25} />
      <Box x={930} y={414} w={110} h={76} title="SSD1306" sub="128×64 · I²C 0x3C" c={sel === '21' || sel === '22' || hover === '21' || hover === '22' ? ACC : MUTE} />

      {/* ---------------- GPIO13: alarm buzzer via NPN low-side driver */}
      <Lane id="13" {...L} hit={{ x: 695, y: 500, w: 455, h: 74 }}>
        {(c) => (
          <>
            <W d="M690,536 H720" c={c} />
            <RH x={720} y={536} len={50} label="1k" c={c} />
            <W d="M770,536 H830" c={c} />
            <Box x={830} y={518} w={70} h={36} title="S8050" sub="NPN driver" c={c} />
            <W d="M900,536 H940" c={c} />
            <circle cx={958} cy={536} r={16} fill={SUNK} stroke={c} strokeWidth={1.25} />
            <text x={958} y={540} textAnchor="middle" fontSize={11} fill={INK} style={font}>
              BZ
            </text>
            <text x={958} y={566} textAnchor="middle" fontSize={10.5} fill={DIM} style={font}>
              buzzer · local alarm
            </text>
            <W d="M974,536 H1030" c={c} />
            <Term x={1034} y={536} label="+5 V" c={c} anchor="start" />
          </>
        )}
      </Lane>

      {/* power entry note */}
      <g>
        <rect x={470} y={590} width={670} height={62} rx={4} fill="#141310" stroke="rgba(244,239,230,0.1)" />
        <text x={484} y={609} fontSize={11} fill={FAINT} style={font} letterSpacing=".1em">
          POWER ENTRY
        </text>
        <text x={484} y={627} fontSize={11} fill={MUTE} style={font}>
          48 V bus → 5 A fuse → SMBJ58A TVS → buck 12 V → AMS1117 3V3
        </text>
        <text x={484} y={643} fontSize={11} fill={DIM} style={font}>
          Galvanic isolation: PC817 on relay drives · common GND star point
        </text>
      </g>
    </svg>
    </div>
  )
}
