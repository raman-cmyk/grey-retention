/**
 * POP-001: a popup's numbers once it lives in Klaviyo as a form: how many
 * times Klaviyo showed it and how many visitors signed up, from Klaviyo's
 * form report (`POST /api/form-values-reports`, a read-only report
 * question the client lets through while the write lock is on). Pure
 * parsing here; the page model asks and falls back to GROS's own counts
 * when Klaviyo cannot answer.
 */

import type { KlaviyoClient } from '@/lib/providers/klaviyo/client'

export const formReportPath = '/api/form-values-reports'

export type FormStats = { views: number; submissions: number }

/** The report question for a set of forms, over the last 30 days. */
export function formReportBody(formIds: string[]) {
  return {
    data: {
      type: 'form-values-report',
      attributes: {
        statistics: ['viewed_form', 'submits'],
        timeframe: { key: 'last_30_days' },
        group_by: ['form_id'],
        filter: `any(form_id,[${formIds.map((id) => JSON.stringify(id)).join(',')}])`
      }
    }
  }
}

/** Klaviyo's answer as a map form id → numbers; unknown shapes give nothing. */
export function parseFormReport(body: unknown): Map<string, FormStats> {
  const out = new Map<string, FormStats>()
  const results = (
    body as { data?: { attributes?: { results?: unknown } } } | null
  )?.data?.attributes?.results
  if (!Array.isArray(results)) return out
  for (const r of results) {
    const id = (r as { groupings?: { form_id?: unknown } })?.groupings?.form_id
    const s = (r as { statistics?: Record<string, unknown> })?.statistics ?? {}
    if (typeof id !== 'string') continue
    const n = (v: unknown) =>
      typeof v === 'number' && Number.isFinite(v)
        ? Math.max(0, Math.round(v))
        : 0
    out.set(id, { views: n(s.viewed_form), submissions: n(s.submits) })
  }
  return out
}

/** Asks Klaviyo once for all forms; an empty map when it cannot answer. */
export async function readFormStats(
  client: KlaviyoClient,
  formIds: string[]
): Promise<Map<string, FormStats>> {
  const ids = [...new Set(formIds)].filter((id) =>
    /^[A-Za-z0-9]{1,32}$/.test(id)
  )
  if (ids.length === 0) return new Map()
  try {
    return parseFormReport(
      await client.query(formReportPath, formReportBody(ids), 'forms:read')
    )
  } catch {
    return new Map()
  }
}

const keepFor = 60_000
const kept = new Map<
  string,
  { at: number; ids: Set<string>; stats: Promise<Map<string, FormStats>> }
>()

/**
 * POP-BACK-001: one store's numbers, kept for a minute. The Popups page is
 * drawn again behind every window and after every save there, and Klaviyo
 * allows only a few of these reports. No answer is never kept.
 */
export async function keptFormStats(
  tenantId: string,
  formIds: string[],
  read: (ids: string[]) => Promise<Map<string, FormStats>>,
  now = Date.now()
): Promise<Map<string, FormStats>> {
  const had = kept.get(tenantId)
  if (had && now - had.at < keepFor && formIds.every((id) => had.ids.has(id)))
    return had.stats
  for (const [key, k] of kept) if (now - k.at >= keepFor) kept.delete(key)
  const entry = { at: now, ids: new Set(formIds), stats: read(formIds) }
  kept.set(tenantId, entry)
  const drop = () => {
    if (kept.get(tenantId) === entry) kept.delete(tenantId)
  }
  try {
    const stats = await entry.stats
    if (stats.size === 0) drop()
    return stats
  } catch (error) {
    drop()
    throw error
  }
}
