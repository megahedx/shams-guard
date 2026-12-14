export const f = (v: number | null | undefined, d = 2) => (v == null || !isFinite(v) ? '—' : v.toFixed(d))
export const signed = (v: number | null | undefined, d = 2) => (v == null || !isFinite(v) ? '—' : (v >= 0 ? '+' : '−') + Math.abs(v).toFixed(d))
export const int = (v: number | null | undefined) => (v == null || !isFinite(v) ? '—' : Math.round(v).toLocaleString('en-US'))
export const pct = (v: number | null | undefined, d = 1) => (v == null || !isFinite(v) ? '—' : (v * 100).toFixed(d))

export function hms(iso: string | undefined) {
  if (!iso) return '--:--:--'
  const d = new Date(iso)
  if (isNaN(+d)) return iso.slice(11, 19) || iso
  return d.toTimeString().slice(0, 8)
}

export function hmsms(iso: string | undefined) {
  if (!iso) return '--:--:--.---'
  const d = new Date(iso)
  if (isNaN(+d)) return iso
  return d.toTimeString().slice(0, 8) + '.' + String(d.getMilliseconds()).padStart(3, '0')
}

export const titleCase = (s: string) => s.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())

export function bytes(n: number) {
  if (!isFinite(n)) return '—'
  if (n >= 1024 * 1024) return (n / 1024 / 1024).toFixed(2) + ' MB'
  if (n >= 1024) return (n / 1024).toFixed(1) + ' KB'
  return n + ' B'
}

/** Estimated on-target (ESP32 @ 240 MHz) TinyML inference time — the backend reports a host benchmark. */
export const ESP32_INFERENCE_EST_US = 340

/** Honest µs formatting: never round a sub-microsecond host benchmark down to "0". */
export function usFmt(v: number | null | undefined) {
  if (v == null || !isFinite(v)) return '—'
  if (v === 0) return '0'
  const a = Math.abs(v)
  if (a < 1) return v.toFixed(a < 0.1 ? 3 : 2)
  if (a < 10) return v.toFixed(2)
  if (a < 100) return v.toFixed(1)
  return Math.round(v).toLocaleString('en-US')
}
