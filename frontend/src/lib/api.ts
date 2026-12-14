// REST + WebSocket client for the SHAMS-Guard backend (CONTRACT.md §2).
import type { BomRow, ClassMetric, Evidence, HistoryPoint, MlMetrics, RtmRow, Tick } from './types'

function resolveBase(): string {
  const q = new URLSearchParams(location.search).get('api')
  if (q) return q.replace(/\/$/, '')
  const env = import.meta.env.VITE_API_BASE as string | undefined
  if (env) return env.replace(/\/$/, '')
  // Vite dev (5173) & preview (4173) proxy /api and /ws to :8000; on :8000 the backend
  // serves the bundle itself — either way stay same-origin.
  if (['5173', '4173', '8000'].includes(location.port)) return ''
  return 'http://localhost:8000'
}

export const API_BASE = resolveBase()
export const API_LABEL = API_BASE || 'http://localhost:8000 (via proxy)'

export function wsUrl(): string {
  if (!API_BASE) return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws/live`
  return API_BASE.replace(/^http/, 'ws') + '/ws/live'
}

async function req<T>(path: string, init?: RequestInit, timeoutMs = 3500): Promise<T> {
  const ctl = new AbortController()
  const t = setTimeout(() => ctl.abort(), timeoutMs)
  try {
    const res = await fetch(API_BASE + path, {
      ...init,
      signal: ctl.signal,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    })
    if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${path}`)
    const text = await res.text()
    return (text ? JSON.parse(text) : {}) as T
  } finally {
    clearTimeout(t)
  }
}

const post = <T = unknown>(path: string, body?: unknown) =>
  req<T>(path, { method: 'POST', body: body === undefined ? undefined : JSON.stringify(body) })

export const api = {
  state: () => req<Partial<Tick> & { history?: HistoryPoint[] }>('/api/state'),
  history: async () => {
    const r = await req<unknown>('/api/history')
    if (Array.isArray(r)) return r as HistoryPoint[]
    const o = r as Record<string, unknown>
    return (Array.isArray(o.history) ? o.history : Array.isArray(o.points) ? o.points : []) as HistoryPoint[]
  },
  fault: (type: string, active: boolean) => post(`/api/faults/${type}`, { active }),
  attack: (type: string) => post<Record<string, unknown>>(`/api/attacks/${type}`),
  reset: () => post('/api/reset'),
  ack: (id: string) => post(`/api/alarms/${encodeURIComponent(id)}/ack`),
  shelve: (id: string) => post(`/api/alarms/${encodeURIComponent(id)}/shelve`),
  zoneCmd: (body: { loadRelay: boolean; chargeRelay: boolean; fanDutyPct: number }) => post('/api/zones/zA/cmd', body),
  scenario: (name: string) => post<Record<string, unknown>>(`/api/demo/scenario/${name}`),
  mlMetrics: async () => normalizeMl(await req<unknown>('/api/ml/metrics')),
  evidence: async () => normalizeEvidence(await req<unknown>('/api/evidence')),
}

// ---------------------------------------------------------------- normalisers
// The contract names the content of /api/ml/metrics and /api/evidence but not exact
// keys, so accept common spellings (camelCase / snake_case / nested) defensively.

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)
function pick(o: Obj, ...keys: string[]): unknown {
  for (const k of keys) {
    if (k.includes('.')) {
      const [a, b] = k.split('.')
      const inner = o[a]
      if (isObj(inner) && inner[b] !== undefined) return inner[b]
    } else if (o[k] !== undefined) return o[k]
  }
  return undefined
}
const num = (v: unknown, d = 0) => (typeof v === 'number' && isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && isFinite(+v) ? +v : d)
const str = (v: unknown, d = '') => (typeof v === 'string' ? v : v == null ? d : String(v))

export function normalizeMl(raw: unknown): MlMetrics {
  if (!isObj(raw)) throw new Error('ml metrics: not an object')
  const o = isObj(raw.metrics) ? { ...raw, ...raw.metrics } : raw
  const confusion = (pick(o, 'confusionMatrix', 'confusion_matrix', 'confusion', 'cm') ?? []) as number[][]
  let labels = (pick(o, 'labels', 'classes', 'class_names', 'classNames') ?? []) as string[]
  const pcRaw = pick(o, 'perClass', 'per_class', 'classReport', 'class_report', 'report')
  let perClass: ClassMetric[] = []
  if (Array.isArray(pcRaw)) {
    perClass = pcRaw.filter(isObj).map((r) => ({
      label: str(pick(r, 'label', 'class', 'name')),
      precision: num(pick(r, 'precision', 'p')),
      recall: num(pick(r, 'recall', 'r')),
      f1: num(pick(r, 'f1', 'f1Score', 'f1_score', 'f1-score')),
      support: num(pick(r, 'support', 'n', 'count')),
    }))
  } else if (isObj(pcRaw)) {
    perClass = Object.entries(pcRaw)
      .filter(([k, v]) => isObj(v) && !['accuracy', 'macro avg', 'weighted avg'].includes(k))
      .map(([k, v]) => {
        const r = v as Obj
        return { label: k, precision: num(pick(r, 'precision')), recall: num(pick(r, 'recall')), f1: num(pick(r, 'f1', 'f1-score', 'f1_score')), support: num(pick(r, 'support')) }
      })
  }
  if (!labels.length) labels = perClass.map((p) => p.label)
  if (!Array.isArray(confusion) || !confusion.length) throw new Error('ml metrics: no confusion matrix')
  if (!perClass.length) {
    perClass = labels.map((label, i) => {
      const tp = confusion[i]?.[i] ?? 0
      const row = (confusion[i] ?? []).reduce((a, b) => a + b, 0)
      const col = confusion.reduce((a, r) => a + (r[i] ?? 0), 0)
      const precision = col ? tp / col : 0
      const recall = row ? tp / row : 0
      return { label, precision, recall, f1: precision + recall ? (2 * precision * recall) / (precision + recall) : 0, support: row }
    })
  }
  const lim = pick(o, 'limitations', 'simToRealLimitations', 'sim_to_real_limitations', 'sim_to_real', 'notes')
  const accuracy = num(pick(o, 'accuracy', 'acc', 'test_accuracy'))
  const macroF1 = num(pick(o, 'macroF1', 'macro_f1', 'f1_macro', 'macro avg.f1-score'))
  return {
    modelName: str(pick(o, 'modelName', 'model_name', 'model', 'name'), 'TinyML classifier'),
    accuracy: accuracy > 1 ? accuracy / 100 : accuracy,
    macroF1: macroF1 > 1 ? macroF1 / 100 : macroF1 || perClass.reduce((a, c) => a + c.f1, 0) / Math.max(1, perClass.length),
    labels,
    confusion,
    perClass,
    flashBytes: num(pick(o, 'flashBytes', 'flash_bytes', 'flash', 'footprint.flashBytes', 'footprint.flash_bytes', 'model_size_bytes')),
    ramBytes: num(pick(o, 'ramBytes', 'ram_bytes', 'ram', 'arena_bytes', 'footprint.ramBytes', 'footprint.ram_bytes', 'tensor_arena_bytes')),
    inferenceUs: num(pick(o, 'inferenceUs', 'inference_us', 'latencyUs', 'latency_us', 'footprint.inferenceUs', 'footprint.inference_us')),
    limitations: Array.isArray(lim) ? lim.map((x) => str(x)) : typeof lim === 'string' ? [lim] : [],
    trainedOn: str(pick(o, 'trainedOn', 'trained_on', 'dataset'), '') || undefined,
  }
}

export function normalizeEvidence(raw: unknown): Evidence {
  if (!isObj(raw)) throw new Error('evidence: not an object')
  const rtmRaw = pick(raw, 'rtm', 'traceability', 'requirements', 'traceabilityMatrix', 'traceability_matrix')
  const rtmArr: unknown[] = Array.isArray(rtmRaw) ? rtmRaw : isObj(rtmRaw) ? Object.entries(rtmRaw).map(([k, v]) => (isObj(v) ? { id: k, ...v } : { id: k, status: v })) : []
  const rtm: RtmRow[] = rtmArr.filter(isObj).map((r) => {
    const tests = pick(r, 'tests', 'testIds', 'test_ids', 'test', 'testId', 'test_id')
    const status = str(pick(r, 'status', 'result', 'verdict'), 'PENDING').toUpperCase()
    return {
      req: str(pick(r, 'req', 'id', 'reqId', 'req_id', 'requirement_id')),
      title: str(pick(r, 'title', 'requirement', 'description', 'desc', 'name')),
      tests: Array.isArray(tests) ? tests.map((t) => str(t)) : tests ? [str(tests)] : [],
      status: status === 'PASSED' || status === 'TRUE' ? 'PASS' : status === 'FAILED' || status === 'FALSE' ? 'FAIL' : status,
      lastRun: str(pick(r, 'lastRun', 'last_run', 'timestamp', 'lastRunAt'), '') || undefined,
      rubric: str(pick(r, 'rubric', 'rubricTag', 'chapter'), '') || undefined,
    }
  })
  const bomRaw = pick(raw, 'bom', 'BOM', 'billOfMaterials', 'bill_of_materials')
  const bomArr = Array.isArray(bomRaw) ? bomRaw : isObj(bomRaw) && Array.isArray(bomRaw.items) ? (bomRaw.items as unknown[]) : []
  const bom: BomRow[] = bomArr.filter(isObj).map((r) => ({
    item: str(pick(r, 'item', 'name', 'part', 'component', 'description')),
    qty: num(pick(r, 'qty', 'quantity'), 1),
    unitEgp: num(pick(r, 'unitEgp', 'unit_egp', 'unitPriceEgp', 'unit_price_egp', 'priceEgp', 'price_egp', 'unit_price', 'price')),
    zone: str(pick(r, 'zone'), '') || undefined,
    note: str(pick(r, 'note', 'notes'), '') || undefined,
  }))
  const protRaw = pick(raw, 'protection', 'protectionCalcs', 'protection_calcs', 'hardwareProtection', 'hardware_protection', 'calculations')
  let protection: Evidence['protection'] = []
  if (Array.isArray(protRaw)) protection = protRaw.filter(isObj).map((r) => ({ label: str(pick(r, 'label', 'name', 'item')), value: str(pick(r, 'value', 'result', 'calc')) }))
  else if (isObj(protRaw)) protection = Object.entries(protRaw).map(([k, v]) => ({ label: k, value: isObj(v) ? JSON.stringify(v) : str(v) }))
  if (!rtm.length && !bom.length) throw new Error('evidence: empty')
  return { rtm, bom, protection }
}
