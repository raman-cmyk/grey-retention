import { expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { designClaimEvidence } from './brand-kit'
import { checkCopy } from '@/features/email/copy-qa/check'

it('recognizes the catalog title, variants and separately approved facts', () => {
  const title = '100% Grass-Fed Tallow Balm'
  const variant = 'Lavender 2% Blend'
  const fact = '60-day money-back guarantee'
  const approvedClaims = designClaimEvidence(
    [],
    [{ fact }],
    [{ title }],
    [{ variants: [{ title: variant }] }]
  )
  expect(approvedClaims).toEqual([fact, title, variant])
  const result = checkCopy({
    draft: {
      subject: title,
      preview: variant,
      blocks: [{ id: 'hero', text: 'Each order has a ' + fact }]
    },
    facts: {
      approvedClaims,
      bannedPhrases: [],
      reviewsVerified: false,
      freeShipping: null,
      deliveryDays: null,
      returnDays: null,
      guaranteeDays: null
    },
    codes: [],
    maxDiscountPercent: 0,
    productNames: [title],
    sendAt: '2099-01-01'
  })
  expect(result.failures).toEqual([])
})
