import 'server-only'
import { z } from 'zod'
import {
  fetchTransport,
  KlaviyoError,
  klaviyoHost,
  type KlaviyoTransport
} from './client'

const cell = z.union([
  z.string().max(2000),
  z.number().finite(),
  z.boolean(),
  z.null()
])
const resultSchema = z.object({
  data: z.object({
    attributes: z.object({
      status: z.enum(['success', 'clarification']),
      answer: z.string().max(20000),
      warnings: z.array(z.string().max(2000)).max(30).default([]),
      result_sets: z
        .array(
          z.object({
            columns: z
              .array(
                z.object({
                  name: z.string().max(200),
                  type: z.string().max(40)
                })
              )
              .max(30),
            rows: z.array(z.array(cell).max(30)).max(1000),
            row_count: z.number().int().nonnegative(),
            rows_returned: z.number().int().nonnegative(),
            completeness: z.enum(['complete', 'sample', 'truncated']),
            description: z.string().max(2000).nullable().optional(),
            caveats: z.array(z.string().max(2000)).max(30).default([])
          })
        )
        .max(10)
        .default([])
    })
  })
})

/** Klaviyo's read-only semantic analytics service, also used by Composer.
 * API reference: /en/reference/ask_analytics_question_beta (5 Dec 2026).
 * No automatic retry: each question consumes the account's AI allowance.
 * SQL is intentionally not retained; Klaviyo defines it as explanation only.
 */
export async function askKlaviyoAnalytics(
  key: string,
  question: string,
  transport: KlaviyoTransport = fetchTransport
) {
  const q = z.string().trim().min(1).max(2000).parse(question)
  const endpoint = '/api/ksql-ask'
  const response = await transport({
    method: 'POST',
    url: `${klaviyoHost}${endpoint}`,
    headers: {
      authorization: `Klaviyo-API-Key ${key}`,
      revision: '2026-10-15.pre',
      accept: 'application/vnd.api+json',
      'content-type': 'application/vnd.api+json'
    },
    body: JSON.stringify({
      data: { type: 'ksql-ask', attributes: { question: q, max_rows: 25 } }
    }),
    timeoutMs: 35000
  })
  if (response.status < 200 || response.status >= 300) {
    let code: string | undefined
    try {
      const v = JSON.parse(response.body)?.errors?.[0]?.code
      if (typeof v === 'string' && /^[a-z_]{1,60}$/.test(v)) code = v
    } catch {}
    throw new KlaviyoError(
      response.status === 401
        ? 'bad_key'
        : response.status === 403
          ? 'missing_scope'
          : response.status === 429
            ? 'rate_limited'
            : response.status >= 500
              ? 'unavailable'
              : 'rejected',
      { endpoint, status: response.status, code }
    )
  }
  const parsed = resultSchema.safeParse(JSON.parse(response.body))
  if (!parsed.success) throw new KlaviyoError('invalid_response', { endpoint })
  return {
    ...parsed.data.data.attributes,
    freshness: 'Analytics data can be about 30 minutes behind account activity.'
  }
}
