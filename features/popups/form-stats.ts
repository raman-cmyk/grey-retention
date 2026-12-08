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
        statistics: ['viewed_form', 'submitted_form'],
        timeframe: { key: 'last_30_days' },
        group_by: ['form_id'],
        filter: `contains-any(form_id,[${formIds.map((id) => JSON.stringify(id)).join(',')}])`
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
    out.set(id, { views: n(s.viewed_form), submissions: n(s.submitted_form) })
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
