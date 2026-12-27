import { describe, expect, it } from 'vitest'
import type { z } from 'zod'
import type { stealSkillReview } from './contracts'
import {
  checkEmailProportions,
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
