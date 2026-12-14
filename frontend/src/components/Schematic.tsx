// Interactive 2D microgrid schematic — Zone C (PV field) → Zone A (battery/inverter) → Zone B (load centre).
import type { Tick } from '../lib/types'
import { useUi } from '../lib/ui'
import { f } from '../lib/format'
import { cx } from './ui'

const C = {
  line: 'rgba(244,239,230,0.09)',
  lineStrong: 'rgba(244,239,230,0.18)',
  ink: '#F4EFE6',
  ink2: '#D6CFC2',
  mute: '#B5AE9F',
  dim: '#9C9586',
  faint: '#8A8375',
  accent: '#14B8A6',
  solar: '#F59E0B',
  ok: '#22C55E',
  warn: '#EAB308',
  crit: '#EF4444',
  panel: '#141310',
  raised: '#1C1A16',
  sunken: '#0F0E0B',
}

function Flow({ d, kw, color, reverse, max = 6 }: { d: string; kw: number; color: string; reverse?: boolean; max?: number }) {
  const mag = Math.abs(kw)
  const live = mag > 0.02
  const w = 1.5 + 4.5 * Math.min(1, mag / max)
  const dur = Math.max(0.35, 2.6 - mag * 0.38)
  return (
    <g>
      <path d={d} fill="none" stroke={C.lineStrong} strokeWidth={w + 3} strokeLinecap="round" strokeLinejoin="round" opacity={0.35} />
      <path d={d} fill="none" stroke={color} strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" opacity={live ? 0.28 : 0.08} />
      {live && <path d={d} fill="none" stroke={color} strokeWidth={Math.max(1.5, w - 0.5)} strokeLinejoin="round" className={cx('flow-line', reverse && 'reverse')} style={{ animationDuration: `${dur}s` }} />}
    </g>
  )
}

function Chip({ x, y, label, value, color, anchor = 'start', w = 92 }: { x: number; y: number; label: string; value: string; color: string; anchor?: 'start' | 'middle' | 'end'; w?: number }) {
  const x0 = anchor === 'start' ? x : anchor === 'middle' ? x - w / 2 : x - w
  return (
    <g transform={`translate(${x0},${y})`}>
      <rect width={w} height={20} rx={3} fill={C.sunken} stroke={color} strokeOpacity={0.45} />
      <text x={7} y={13.5} fontSize={11} fill={C.dim} fontFamily="var(--font-mono)" letterSpacing=".04em">
        {label}
      </text>
      <text x={w - 7} y={13.5} fontSize={10.5} fill={color} textAnchor="end" fontFamily="var(--font-mono)" fontWeight={600}>
        {value}
      </text>
    </g>
  )
}

function NodeGlyph({ x, y, id, proto, status, sub, hmac, end }: { x: number; y: number; id: string; proto: string; status: string; sub: string; hmac: boolean; end?: boolean }) {
  const tx = end ? -12 : 12
  const anchor = end ? 'end' : 'start'
  const off = status === 'offline'
  const col = off ? C.faint : status === 'online' ? C.ok : status === 'degraded' ? C.crit : C.warn
  return (
    <g transform={`translate(${x},${y})`} opacity={off ? 0.6 : 1}>
      {!off && <circle r={7} fill={col} className="pulse-ring" />}
      <circle r={6} fill={C.panel} stroke={col} strokeWidth={1.5} />
      <circle r={2.4} fill={col} />
      <text x={tx} y={-2} textAnchor={anchor} fontSize={11} fill={off ? C.dim : C.ink} fontFamily="var(--font-mono)" fontWeight={600} textDecoration={off ? 'line-through' : undefined}>
        {id}
      </text>
      <text x={tx} y={11} textAnchor={anchor} fontSize={11} fill={C.dim} fontFamily="var(--font-mono)">
        {proto} · {sub}
      </text>
      {!hmac && (
        <text x={tx} y={23} textAnchor={anchor} fontSize={11} fill={C.crit} fontFamily="var(--font-mono)">
          HMAC ✕
        </text>
      )}
      {off && (
        <text x={tx} y={end ? -14 : 23} textAnchor={anchor} fontSize={11} fill={C.crit} fontFamily="var(--font-mono)" fontWeight={600}>
          LWT · offline
        </text>
      )}
    </g>
  )
}

function ZoneFrame({ x, y, w, h, code, title, sub, selected, alert, onClick }: { x: number; y: number; w: number; h: number; code: string; title: string; sub: string; selected: boolean; alert?: boolean; onClick: () => void }) {
  const stroke = alert ? C.crit : selected ? C.accent : C.line
  return (
    <g onClick={onClick} className="cursor-pointer">
      <rect x={x} y={y} width={w} height={h} rx={6} fill={selected ? 'rgba(20,184,166,0.035)' : 'rgba(244,239,230,0.012)'} stroke={stroke} strokeOpacity={alert ? 0.85 : selected ? 0.65 : 1} strokeWidth={1} />
      {/* corner ticks */}
      {[
        [x, y, 1, 1],
        [x + w, y, -1, 1],
        [x, y + h, 1, -1],
        [x + w, y + h, -1, -1],
      ].map(([cx_, cy, sx, sy], i) => (
        <path key={i} d={`M${cx_ + sx * 10},${cy}H${cx_}V${cy + sy * 10}`} fill="none" stroke={alert ? C.crit : selected ? C.accent : C.dim} strokeWidth={1.5} />
      ))}
      <text x={x + 14} y={y + 22} fontSize={11} fill={selected ? C.accent : C.faint} fontFamily="var(--font-mono)" letterSpacing=".14em">
        {code}
      </text>
      <text x={x + 14} y={y + 39} fontSize={13} fill={C.ink} fontWeight={500}>
        {title}
      </text>
      <text x={x + 14} y={y + 54} fontSize={10} fill={C.dim} fontFamily="var(--font-mono)">
        {sub}
      </text>
    </g>
  )
}

export function Schematic({ tick }: { tick: Tick }) {
  const { selectedZone, setSelectedZone } = useUi()
  const { zA, zB, zC } = tick.zones
  const b = tick.balance
  const spoof = b.physicsViolation || zB.revoked
  const broker = tick.brokerOnline
  const pBatt = zA.pBattKw
  const discharging = pBatt > 0.02
  const pLoadTrue = zB.pLoadTrueKw
  const tripped = !zA.loadRelay
  const soc = Math.max(0, Math.min(100, zA.socPct))
  const soil = Math.max(0, Math.min(1, zC.soilingIndex))
  const tInvCol = zA.tInverterC > 70 ? C.crit : zA.tInverterC > 55 ? C.warn : C.ink2

  return (
    <div className="-mx-1 overflow-x-auto px-1 pb-1">
    <svg viewBox="0 0 1120 470" className="block h-auto w-full min-w-[820px] select-none" role="img" aria-label="Microgrid schematic">
      <defs>
        <pattern id="soil" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
          <line x1="0" y1="0" x2="0" y2="6" stroke={C.solar} strokeWidth="2" opacity="0.5" />
        </pattern>
      </defs>

      {/* ---------------------------------------------------- data plane */}
      <g>
        <rect x={470} y={10} width={180} height={44} rx={4} fill={C.sunken} stroke={broker ? C.lineStrong : C.crit} strokeOpacity={broker ? 1 : 0.8} />
        <text x={482} y={28} fontSize={11} fill={C.dim} fontFamily="var(--font-mono)" letterSpacing=".12em">
          BROKER · TWIN
        </text>
        <text x={482} y={44} fontSize={11} fill={broker ? C.ink2 : C.crit} fontFamily="var(--font-mono)" fontWeight={600}>
          {broker ? 'mosquitto · TLS 8883' : 'OFFLINE · buffering'}
        </text>
        <circle cx={636} cy={24} r={3.5} fill={broker ? C.ok : C.crit} />
        {[
          { d: 'M340,116 C340,62 410,36 470,34', on: zC.status !== 'offline', label: 'LoRaWAN SF' + zC.sf, lx: 382, ly: 66, lw: 92 },
          { d: 'M724,116 C724,68 690,40 650,34', on: zA.status !== 'offline', label: 'MQTT/TLS', lx: 702, ly: 66, lw: 68 },
          { d: 'M1090,116 C1090,48 780,22 650,24', on: zB.status !== 'offline' && !zB.revoked, label: zB.revoked ? 'REVOKED' : 'CoAP→MQTT', lx: 890, ly: 42, lw: 78 },
        ].map((l, i) => (
          <g key={i}>
            <path d={l.d} fill="none" stroke={!broker || !l.on ? C.crit : C.dim} strokeWidth={1} strokeDasharray="2 4" opacity={!broker || !l.on ? 0.55 : 0.7} className={broker && l.on ? 'flow-line' : undefined} style={{ animationDuration: '1.8s', strokeDasharray: '2 5' }} />
            <rect x={l.lx - l.lw / 2} y={l.ly - 11} width={l.lw} height={16} rx={3} fill={C.panel} stroke={!l.on ? C.crit : C.line} strokeOpacity={0.85} />
            <text x={l.lx} y={l.ly} textAnchor="middle" fontSize={10.5} fill={!l.on ? C.crit : C.mute} fontFamily="var(--font-mono)">
              {l.label}
            </text>
          </g>
        ))}
      </g>

      {/* ---------------------------------------------------- zone frames */}
      <ZoneFrame x={12} y={100} w={346} h={360} code="ZONE C · zC" title="Remote PV Array Field" sub="2.5 km · LoRaWAN Class A EU868" selected={selectedZone === 'zC'} onClick={() => setSelectedZone('zC')} />
      <ZoneFrame x={378} y={100} w={364} h={360} code="ZONE A · zA" title="Battery & Inverter Room" sub="ESP32 · Wi-Fi MQTT v5/TLS · TinyML" selected={selectedZone === 'zA'} alert={tripped || zA.tInverterC > 70} onClick={() => setSelectedZone('zA')} />
      <ZoneFrame x={762} y={100} w={346} h={360} code="ZONE B · zB" title="Load Center & Meter" sub="CoAP CON+Observe → Node-RED" selected={selectedZone === 'zB'} alert={spoof} onClick={() => setSelectedZone('zB')} />

      {/* ---------------------------------------------------- power flows */}
      {/* PV: array → long feeder → MPPT */}
      <Flow d="M180,318 V372 H420" kw={zC.pPvKw} color={C.solar} />
      {/* MPPT → DC bus */}
      <Flow d="M492,372 H540" kw={zC.pPvKw} color={C.solar} />
      {/* battery ↔ bus */}
      <Flow d="M506,214 H540" kw={pBatt} color={C.accent} reverse={!discharging} />
      {/* bus → inverter */}
      <Flow d="M540,222 H592" kw={pLoadTrue + b.pLossKw} color={C.ink2} />
      {/* inverter → meter (AC) */}
      <Flow d="M680,222 H806" kw={pLoadTrue} color={spoof ? C.crit : C.ink2} />
      {/* meter → feeders */}
      <Flow d="M858,222 H920 V160 H990" kw={pLoadTrue * 0.4} color={spoof ? C.crit : C.ink2} max={3} />
      <Flow d="M920,222 H990" kw={pLoadTrue * 0.35} color={spoof ? C.crit : C.ink2} max={3} />
      <Flow d="M920,222 V300 H990" kw={pLoadTrue * 0.25} color={spoof ? C.crit : C.ink2} max={3} />
      {/* losses */}
      <Flow d="M636,252 V318" kw={b.pLossKw} color={C.dim} max={1} />

      {/* ---------------------------------------------------- Zone C content */}
      <g>
        {Array.from({ length: 12 }).map((_, i) => {
          const col = i % 4
          const row = Math.floor(i / 4)
          const x = 36 + col * 50
          const y = 178 + row * 44
          const lit = Math.min(1, zC.irradianceWm2 / 1000)
          return (
            <g key={i}>
              <rect x={x} y={y} width={44} height={38} rx={2} fill={`rgba(245,158,11,${0.04 + lit * 0.14})`} stroke={C.lineStrong} />
              <path d={`M${x + 22},${y}V${y + 38}M${x},${y + 19}H${x + 44}`} stroke={C.line} />
              {soil > 0.15 && <rect x={x} y={y} width={44} height={38} rx={2} fill="url(#soil)" opacity={Math.min(0.9, soil * 1.8)} />}
            </g>
          )
        })}
        <text x={36} y={172} fontSize={11} fill={C.dim} fontFamily="var(--font-mono)">
          5.0 kWp · 12 × 415 W
        </text>
        <path d="M58,316 H230" stroke={C.dim} strokeWidth={1} />
        <NodeGlyph x={340} y={124} id="pv01" proto="LoRa" status={zC.status} sub={`SF${zC.sf} · ${zC.payloadBytes}B`} hmac={zC.hmacValid} end />
        <text x={246} y={208} fontSize={10.5} fill={C.dim} fontFamily="var(--font-mono)">
          <tspan x={246}>air {f(zC.airtimeMs, 1)} ms</tspan>
          <tspan x={246} dy={16}>
            duty {f(zC.dutyCyclePct, 3)}%
          </tspan>
          <tspan x={246} dy={16}>
            batt {zC.batteryMv} mV
          </tspan>
        </text>
        <Chip x={28} y={392} label="IRR" value={`${Math.round(zC.irradianceWm2)} W/m²`} color={C.mute} w={150} />
        <Chip x={188} y={392} label="SOIL" value={f(zC.soilingIndex, 2)} color={soil > 0.2 ? C.warn : C.mute} w={150} />
        <Chip x={28} y={418} label="P_pv" value={`${f(zC.pPvKw)} kW`} color={C.solar} w={150} />
        <Chip x={188} y={418} label="T_panel" value={`${f(zC.tPanelC, 1)} °C`} color={C.mute} w={150} />
      </g>

      {/* ---------------------------------------------------- Zone A content */}
      <g>
        {/* battery bank */}
        <rect x={404} y={168} width={102} height={92} rx={3} fill={C.sunken} stroke={C.lineStrong} />
        {Array.from({ length: 4 }).map((_, i) => {
          const x = 412 + i * 23
          const filled = (soc / 100) * 70
          const col = soc < 20 ? C.crit : soc < 35 ? C.warn : C.accent
          return (
            <g key={i}>
              <rect x={x} y={178} width={18} height={72} rx={1.5} fill="none" stroke={C.line} />
              <rect x={x + 1} y={249 - filled} width={16} height={filled} fill={col} opacity={0.75} />
              <rect x={x + 6} y={175} width={6} height={3} fill={C.dim} />
            </g>
          )
        })}
        <text x={455} y={292} textAnchor="middle" fontSize={10.5} fill={C.dim} fontFamily="var(--font-mono)">
          LFP 48 V · 14.4 kWh
        </text>
        <text x={455} y={278} fontSize={10.5} textAnchor="middle" fill={C.ink} fontFamily="var(--font-mono)" fontWeight={600}>
          SoC {f(zA.socPct, 1)}%
        </text>
        {/* DC bus */}
        <rect x={538} y={170} width={4} height={214} fill={C.ink2} opacity={0.55} />
        <text x={548} y={396} fontSize={11} fill={C.dim} fontFamily="var(--font-mono)">
          DC BUS {f(zA.batteryV, 1)} V
        </text>
        {/* MPPT */}
        <rect x={420} y={356} width={72} height={32} rx={3} fill={C.sunken} stroke={C.lineStrong} />
        <text x={456} y={376} fontSize={10} textAnchor="middle" fill={C.ink2} fontFamily="var(--font-mono)">
          MPPT
        </text>
        {/* inverter */}
        <rect x={592} y={194} width={88} height={58} rx={3} fill={C.sunken} stroke={zA.tInverterC > 70 ? C.crit : C.lineStrong} />
        <path d="M602,221 q6,-9 12,0 t12,0" fill="none" stroke={C.mute} strokeWidth={1.35} />
        <text x={670} y={214} fontSize={10.5} textAnchor="end" fill={C.dim} fontFamily="var(--font-mono)">
          DC/AC
        </text>
        <text x={636} y={244} fontSize={10.5} textAnchor="middle" fill={tInvCol} fontFamily="var(--font-mono)" fontWeight={600}>
          {f(zA.tInverterC, 1)} °C
        </text>
        {/* fan */}
        <g transform="translate(704,286)">
          <circle r={13} fill="none" stroke={C.lineStrong} />
          <g style={{ transformOrigin: '0 0', animation: zA.fanDutyPct > 0 ? `spin ${Math.max(0.25, 2.2 - zA.fanDutyPct / 55)}s linear infinite` : undefined }}>
            {[0, 120, 240].map((a) => (
              <path key={a} d="M0,0 Q4,-6 0,-10 Q-3,-6 0,0" fill={zA.fanDutyPct > 0 ? C.mute : C.crit} transform={`rotate(${a})`} />
            ))}
          </g>
          <text x={0} y={28} fontSize={11} textAnchor="middle" fill={zA.fanDutyPct > 0 ? C.dim : C.crit} fontFamily="var(--font-mono)">
            FAN {zA.fanDutyPct}%
          </text>
        </g>
        {/* loss sink */}
        <g transform="translate(636,330)">
          <path d="M-14,0 H14 M-9,5 H9 M-4,10 H4" stroke={C.dim} strokeWidth={1.25} />
        </g>
        {/* load relay */}
        <g transform="translate(700,222)">
          <circle r={4} fill={C.panel} stroke={tripped ? C.crit : C.ok} strokeWidth={1.5} />
          <text x={0} y={-10} fontSize={10.5} textAnchor="middle" fill={tripped ? C.crit : C.dim} fontFamily="var(--font-mono)">
            {tripped ? 'K1 OPEN' : 'K1'}
          </text>
        </g>
        <NodeGlyph end x={724} y={124} id="inv01" proto="MQTT" status={zA.status} sub={`${zA.rssi} dBm`} hmac={zA.hmacValid} />
        <Chip x={392} y={418} label="P_batt" value={`${discharging ? '↓' : pBatt < -0.02 ? '↑' : ' '} ${f(Math.abs(pBatt))} kW`} color={C.accent} w={168} />
        <Chip x={566} y={418} label="P_loss" value={`${f(b.pLossKw)} kW`} color={C.mute} w={162} />
      </g>

      {/* ---------------------------------------------------- Zone B content */}
      <g>
        <circle cx={832} cy={222} r={26} fill={C.sunken} stroke={spoof ? C.crit : C.lineStrong} strokeWidth={spoof ? 1.5 : 1} />
        {spoof && <circle cx={832} cy={222} r={27} fill="none" stroke={C.crit} className="pulse-ring" />}
        <text x={832} y={219} fontSize={10.5} textAnchor="middle" fill={C.dim} fontFamily="var(--font-mono)">
          kWh
        </text>
        <text x={832} y={233} fontSize={10.5} textAnchor="middle" fill={spoof ? C.crit : C.ink} fontFamily="var(--font-mono)" fontWeight={600}>
          {f(zB.pLoadReportedKw)}
        </text>
        {[160, 222, 300].map((y, i) => (
          <g key={y} transform={`translate(1000,${y})`}>
            <path d="M0,10 V-4 L12,-14 L24,-4 V10 Z" fill={C.sunken} stroke={tripped ? C.faint : C.mute} strokeWidth={1.25} />
            <rect x={9} y={2} width={6} height={8} fill={tripped ? C.faint : pLoadTrue > 0.1 ? C.solar : C.faint} opacity={tripped ? 0.4 : 0.85} />
            <text x={32} y={4} fontSize={11} fill={C.dim} fontFamily="var(--font-mono)">
              F{i + 1}
            </text>
          </g>
        ))}
        <NodeGlyph end x={1090} y={124} id="meter01" proto="CoAP" status={zB.revoked ? 'degraded' : zB.status} sub={zB.revoked ? 'REVOKED' : zB.trusted ? 'trusted' : 'untrusted'} hmac={zB.hmacValid} />
        {spoof && (
          <g>
            <rect x={790} y={320} width={170} height={52} rx={3} fill="rgba(244,63,94,0.08)" stroke={C.crit} strokeOpacity={0.7} />
            <text x={800} y={337} fontSize={11} fill={C.crit} fontFamily="var(--font-mono)" letterSpacing=".1em" fontWeight={600}>
              PHYSICS VIOLATION
            </text>
            <text x={800} y={352} fontSize={10} fill={C.ink2} fontFamily="var(--font-mono)">
              reported {f(zB.pLoadReportedKw)} kW
            </text>
            <text x={800} y={365} fontSize={10} fill={C.ink2} fontFamily="var(--font-mono)">
              physics {f(zB.pLoadEstimatedKw)} kW
            </text>
          </g>
        )}
        <Chip x={776} y={418} label="P_load rep." value={`${f(zB.pLoadReportedKw)} kW`} color={spoof ? C.crit : C.ink2} w={156} />
        <Chip x={940} y={418} label="V_ac" value={`${f(zB.voltageAcV, 1)} V`} color={C.mute} w={156} />
        <Chip x={940} y={392} label="f" value={`${f(zB.freqHz, 2)} Hz`} color={C.mute} w={156} />
        <Chip x={776} y={392} label="PF" value={f(zB.powerFactor, 2)} color={C.mute} w={156} />
      </g>

      {/* flow labels */}
      <Chip x={250} y={350} label="P_pv →" value={`${f(zC.pPvKw)} kW`} color={C.solar} w={110} />
      <Chip x={762} y={190} label="P_load" value={`${f(pLoadTrue)}`} color={spoof ? C.crit : C.ink2} w={84} anchor="middle" />
    </svg>
    </div>
  )
}
