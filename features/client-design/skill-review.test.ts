import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import type { stealSkillReview } from './contracts'
import {
  checkEmailProportions,
  checkFlowReview,
  checkFlowRichness,
  checkStealSkillReview,
  stealEmailDesignSkill
} from './skill-review'

const input = {
  reference: { sha256: 'a'.repeat(64), width: 375, height: 1200 },
  previewSha256: 'b'.repeat(64),
  imageIds: ['logo', 'product'],
  approvedClaims: ['60-day guarantee']
}
const report: z.infer<typeof stealSkillReview> = {
  skill: stealEmailDesignSkill.name,
  skill_entry_sha256: stealEmailDesignSkill.entry_sha256,
  skill_revision: stealEmailDesignSkill.prompt_pack_sha256,
  reference_sha256: input.reference.sha256,
  preview_sha256: input.previewSha256,
  canvas_width_px: input.reference.width,
  total_height_px: input.reference.height,
  sections: [
    {
      ordinal: 1,
      top_px: 0,
      bottom_px: 600,
      map_check_passed: true,
      score: 95,
      major_or_critical_issues: []
    },
    {
      ordinal: 2,
      top_px: 600,
      bottom_px: 1200,
      map_check_passed: true,
      score: 90,
      major_or_critical_issues: []
    }
  ],
  defining_details: [{ detail: 'Two product cards in one row', present: true }],
  images: [
    { asset_id: 'logo', inspected_at_render_size: true, promotional_text: [] },
    {
      asset_id: 'product',
      inspected_at_render_size: true,
      promotional_text: ['60-day guarantee']
    }
  ],
  content_flags: []
}

describe('Steal email design skill review', () => {
  it('accepts a matching skill, reference, rendered preview and complete review', () => {
    expect(checkStealSkillReview(report, input)).toEqual([])
  })

  it('never holds a draft for a missing style detail', () => {
    const styled = structuredClone(report)
    styled.defining_details.push({
      detail: 'Rotated text in the round badge',
      present: false
    })
    expect(checkStealSkillReview(styled, input)).toEqual([])
  })

  it('rejects a different skill, changed HTML preview, incomplete map and missed image claims', () => {
    const changed = structuredClone(report)
    changed.skill_revision = 'c'.repeat(64)
    changed.preview_sha256 = 'd'.repeat(64)
    changed.sections[1]!.top_px = 601
    changed.defining_details[0]!.present = false
    changed.images[1]!.inspected_at_render_size = false
    changed.images[1]!.promotional_text.push('99% saw instant results')
    expect(
      checkStealSkillReview(changed, input).map((issue) => issue.check)
    ).toEqual(['skill', 'visual', 'visual', 'images', 'claims'])
  })
})

describe('whole-email review', () => {
  const inputWithFullReview = { ...input, requireWholeEmail: true }
  const full = {
    section_order_and_rhythm: 80,
    hierarchy_and_typography: 80,
    artwork_and_product_layout: 80,
    spacing_and_details: 80,
    remaining_differences: ['The footer uses the store’s own links.']
  }

  it('requires the whole review and computes the weighted score', () => {
    expect(
      checkStealSkillReview(report, inputWithFullReview)[0]?.message
    ).toContain('whole_email review')
    expect(
      checkStealSkillReview(
        { ...report, whole_email: full },
        inputWithFullReview
      )
    ).toEqual([])
    expect(
      checkStealSkillReview(
        {
          ...report,
          whole_email: { ...full, section_order_and_rhythm: 60 }
        },
        inputWithFullReview
      )[0]?.message
    ).toContain('73.0/100')
  })

  it('flags the short draft even when the model reports a pass', () => {
    expect(
      checkEmailProportions(
        { width: 375, height: 2582 },
        { width: 375, height: 1958 }
      )[0]?.message
    ).toContain('24% shorter')
    expect(
      checkEmailProportions(
        { width: 750, height: 5164 },
        { width: 375, height: 2582 }
      )
    ).toEqual([])
  })
})

it('permits a shorter adaptation without relaxing the longer-layout check', () => {
  const reference = { width: 375, height: 3600 }
  expect(
    checkEmailProportions(reference, { width: 375, height: 1600 }, true)
  ).toEqual([])
  expect(
    checkEmailProportions(reference, { width: 375, height: 6000 }, true)
  ).toHaveLength(1)
})

describe('the review of a flow email (FLOW-DESIGN-001)', () => {
  const review = {
    preview_sha256: input.previewSha256,
    fits_the_moment: 90,
    matches_the_pack: 85,
    hierarchy_and_type: 85,
    spacing_and_details: 80,
    remaining_differences: [],
    images: report.images,
    content_flags: []
  }
  it('needs no skill and no reference', () => {
    expect(checkFlowReview(review, input)).toEqual([])
  })
  it('asks for more than a picture, some text and a button', () => {
    const section = {
      kind: 'live_text' as const,
      html: '<p>Hi</p>',
      link: null,
      alt: null
    }
    const sections = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ ...section, id: `s${i}` }))
    expect(
      checkFlowRichness({ sections: sections(3), images: 1 })[0]!.message
    ).toContain('plainer than the design pack')
    expect(checkFlowRichness({ sections: sections(5), images: 2 })).toEqual([])
  })
  it('takes facts and printed words nobody approved (FLOW-OFFER-001)', () => {
    const images = report.images.map((image) => ({
      ...image,
      promotional_text: ['All skin types']
    }))
    expect(
      checkFlowReview(
        { ...review, images, content_flags: ['Not on the approved list'] },
        input
      )
    ).toEqual([])
  })
  it('asks once for a better look, then takes the email', () => {
    const weak = { ...review, matches_the_pack: 40 }
    expect(checkFlowReview(weak, input)).toHaveLength(1)
    expect(checkFlowReview(weak, { ...input, improved: true })).toEqual([])
  })
  it.each([
    ['another preview', { preview_sha256: 'c'.repeat(64) }, 'exact GROS'],
    ['a look that is not the pack’s', { matches_the_pack: 40 }, 'scored'],
    ['a picture nobody looked at', { images: [] }, 'Inspect each']
  ])('refuses %s', (_name, change, message) => {
    const issues = checkFlowReview({ ...review, ...change }, input)
    expect(issues).toHaveLength(1)
    expect(issues[0]!.message).toContain(message)
  })
})
