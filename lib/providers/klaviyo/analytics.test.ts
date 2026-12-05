// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { askKlaviyoAnalytics } from './analytics'
import { readOnlyRequest } from './client'
const key = 'pk_' + 'a'.repeat(32)
const response = (attributes: unknown) => ({
  status: 200,
  headers: {},
  body: JSON.stringify({ data: { attributes } })
})
describe('native Klaviyo analytics', () => {
  it('uses the beta read-only endpoint and preserves definitions, incomplete rows and warnings without retaining SQL', async () => {
    const send = vi.fn().mockResolvedValue(
      response({
        status: 'success',
        answer: 'Current value is a snapshot, not October month-end LTV.',
        warnings: ['Only scored profiles are included.'],
        result_sets: [
          {
            columns: [{ name: 'value', type: 'double' }],
            rows: [[30]],
            row_count: 10,
            rows_returned: 1,
            completeness: 'sample',
            sql: 'SELECT private',
            caveats: ['Sample only.']
          }
        ]
      })
    )
    const result = await askKlaviyoAnalytics(
      key,
      'What was LTV for October and November?',
      send
    )
    const request = send.mock.calls[0]![0]
    expect(request.headers.revision).toBe('2026-10-15.pre')
    expect(readOnlyRequest(request.method, request.url)).toBe(true)
    expect(JSON.parse(request.body).data.attributes.max_rows).toBe(25)
    expect(result.result_sets[0]?.completeness).toBe('sample')
    expect(result.warnings).toEqual(['Only scored profiles are included.'])
    expect(JSON.stringify(result)).not.toContain('SELECT private')
  })
  it('passes clarification back, and does not retry metered queries on rate limits or exhausted credits', async () => {
    const clarify = vi.fn().mockResolvedValue(
      response({
        status: 'clarification',
        answer: 'Which customer cohort?',
        result_sets: []
      })
    )
    expect((await askKlaviyoAnalytics(key, 'LTV?', clarify)).status).toBe(
      'clarification'
    )
    const send = vi.fn().mockResolvedValue({
      status: 403,
      headers: {},
      body: JSON.stringify({
        errors: [{ code: 'insufficient_ai_credits', detail: key }]
      })
    })
    await expect(
      askKlaviyoAnalytics(key, 'Orders last month?', send)
    ).rejects.toMatchObject({
      kind: 'missing_scope',
      details: { code: 'insufficient_ai_credits' }
    })
    expect(send).toHaveBeenCalledTimes(1)
  })
  it('refuses empty/oversized questions before network access', async () => {
    const send = vi.fn()
    await expect(askKlaviyoAnalytics(key, '', send)).rejects.toThrow()
    await expect(
      askKlaviyoAnalytics(key, 'x'.repeat(2001), send)
    ).rejects.toThrow()
    expect(send).not.toHaveBeenCalled()
  })
})
