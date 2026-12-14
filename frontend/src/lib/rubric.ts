// Authoritative Chapter 10 project rubric — 100 marks. The ONLY categories the Rubric Lens may show.

export const RUBRIC_CATEGORIES = {
  problem: 'Problem & Requirements · 12 pts',
  architecture: 'Architecture & Technology · 15 pts',
  hardware: 'Hardware, Wiring & Protection · 15 pts',
  firmware: 'Firmware & Local Control · 14 pts',
  connectivity: 'Connectivity, Topics & Dashboard · 12 pts',
  security: 'Security, Privacy & Reliability · 10 pts',
  budgets: 'Power, Data, Storage & Cost Budgets · 8 pts',
  testing: 'Testing & Evidence · 10 pts',
  report: 'Report & Demo · 4 pts',
} as const

export type RubricKey = keyof typeof RUBRIC_CATEGORIES
export type RubricCategory = (typeof RUBRIC_CATEGORIES)[RubricKey]

const ALL = Object.values(RUBRIC_CATEGORIES) as string[]
export const RUBRIC_TOTAL = 100

/**
 * Map any tag (one of the 9 categories, a key, or a legacy / backend-provided chapter tag such as
 * "Ch.8 Security (10)") onto exactly one of the 9 authoritative categories.
 */
export function rubricFor(tag: string | undefined | null): RubricCategory | null {
  if (!tag) return null
  if (ALL.includes(tag)) return tag as RubricCategory
  if (tag in RUBRIC_CATEGORIES) return RUBRIC_CATEGORIES[tag as RubricKey]
  const t = tag.toLowerCase()
  const R = RUBRIC_CATEGORIES
  if (/secur|privacy|reliab|spoof|revoc|outage|backfill/.test(t)) return R.security
  if (/budget|cost|energy|power,|storage|bom/.test(t)) return R.budgets
  if (/test|evidence|verif|evaluat|rtm/.test(t)) return R.testing
  if (/report|demo/.test(t)) return R.report
  if (/firmware|edge control|edge ai|tinyml|local control|edge/.test(t)) return R.firmware
  if (/protocol|mqtt|coap|lora|topic|dashboard|alarm|connect/.test(t)) return R.connectivity
  if (/sens|hardware|wiring|protect|interfac|calibr|adc|prototyp|gpio/.test(t)) return R.hardware
  if (/domain|problem|requirement/.test(t)) return R.problem
  if (/architect|twin|analytic|technolog/.test(t)) return R.architecture
  return null
}
