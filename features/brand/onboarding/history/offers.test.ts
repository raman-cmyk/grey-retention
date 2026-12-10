// @vitest-environment node
import { describe, expect, it } from 'vitest'
import type {
  CampaignMessage,
  MessageBody
} from '@/lib/providers/klaviyo/history'
import type { SentEmail } from './facts'
import { historyOfferFindings } from './offers'

const sent = [
  {
    id: 'M1',
    subject: 'A treat for you',
    preview: null,
    sentAt: '2026-12-01T00:00:00Z'
  }
] as SentEmail[]
const messages = [{ id: 'M1', templateId: 'T1' }] as CampaignMessage[]
const body: MessageBody = {
  messageId: 'M1',
  templateId: 'T1',
  editor: 'code',
  html: '<p>Free shipping over $80.</p><p>Free mug with every order.</p><img alt="20% off with code SAVE20" src="/banner.jpg"><p style="display:none">90% off</p>',
  text: null,
  updated: '2026-11-30T00:00:00Z',
  truncated: false
}

describe('offers in email content', () => {
  it('reuses unchanged body text and image descriptions and binds every offer to its message', () => {
    const findings = historyOfferFindings(sent, messages, [body])
    expect(findings).toHaveLength(3)
    expect(
      findings.every(
        (f) => 'ref' in f.evidence && f.evidence.ref === 'klaviyo:campaign:M1'
      )
    ).toBe(true)
    expect(findings.map((f) => f.statement).join(' ')).not.toContain('90%')
  })
  it.each([
    { updated: '2026-12-02T00:00:00Z' },
    { updated: null },
    { truncated: true }
  ])(
    'uses only the actual subject when a template is changed or unproven: %o',
    (change) => {
      expect(
        historyOfferFindings(sent, messages, [{ ...body, ...change }])
      ).toEqual([])
      const withSubject = historyOfferFindings(
        [{ ...sent[0]!, subject: 'Save 10% with code TENOFF' }],
        messages,
        [{ ...body, ...change }]
      )
      expect(withSubject).toHaveLength(1)
      expect(withSubject[0]!.value).toEqual({
        kind: 'percent_off',
        percent: 10
      })
    }
  )
})
