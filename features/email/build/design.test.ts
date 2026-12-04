// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { sampleBlocks, sampleBrand } from '@/features/email/blocks/samples'
import type { Draft } from '@/features/email/assembly/assemble'
import { designA } from './design'

const draft: Draft = {
  subject: 'Meet the oak tray',
  preheader: 'Made by hand, for slow dinners at home.',
  plan: [],
  blocks: [
    sampleBlocks.header_logo,
    sampleBlocks.text,
    sampleBlocks.cta,
    sampleBlocks.footer
  ],
  source: 'model',
  productIds: ['p-tray'],
  code: null
}

describe('drawing the email as coded blocks', () => {
  it('keeps the draft’s blocks and draws them for Klaviyo (REL-FTR)', () => {
    const out = designA(draft, sampleBrand)
    expect(out.blocks).toEqual(draft.blocks)
    expect(out.html).toContain('{% unsubscribe "Unsubscribe" %}')
    expect(out.html).toContain('Meet the oak tray')
  })
})
