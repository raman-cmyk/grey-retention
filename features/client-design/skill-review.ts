import type { z } from 'zod'
import type {
  DesignIssue,
  DesignSubmission,
  flowReview,
  stealSkillReview
} from './contracts'
import { stealEmailDesignSkillName } from './skill'

export const stealEmailDesignSkill = {
  name: stealEmailDesignSkillName,
  entry_sha256:
    '2c57af6f1c0a7e0a99278a6b2b4126e51064ce428ae3c193ac6db34d1dfc9ab3',
  prompt_pack_sha256:
    '0363d32c75f8d9c8f8befd141854a27f6e0bec1b0cbe01f4ffdcc430e22426be'
} as const

type SkillReview = z.infer<typeof stealSkillReview>

export const minimumEmailFidelity = 80

export function checkEmailProportions(
  reference: { width: number; height: number },
  preview: { width: number; height: number },
  allowShorter = false
): DesignIssue[] {
  const referenceRatio = reference.height / reference.width
  const previewRatio = preview.height / preview.width
  if (allowShorter && previewRatio < referenceRatio) return []
  const match =
    Math.min(referenceRatio, previewRatio) /
    Math.max(referenceRatio, previewRatio)
  if (match * 100 >= minimumEmailFidelity) return []
  const percent = Math.round(100 * Math.abs(previewRatio / referenceRatio - 1))
  return [
    {
      check: 'visual',
      message: `At the same width, the draft is ${percent}% ${previewRatio < referenceRatio ? 'shorter' : 'taller'} than the full reference. Match the section heights, visible layout slots and vertical spacing before submitting.`
    }
  ]
}

/** A missing defining detail is recorded in the review and lowers its scores.
 * It never blocks a draft: some details cannot be built as email-safe HTML. */
export function checkStealSkillReview(
  review: SkillReview,
  input: {
    reference: { sha256: string; width: number; height: number }
    previewSha256: string
    imageIds: string[]
    approvedClaims: readonly string[]
    requireWholeEmail?: boolean
  }
): DesignIssue[] {
  const issues: DesignIssue[] = []
  if (
    review.skill_entry_sha256 !== stealEmailDesignSkill.entry_sha256 ||
    review.skill_revision !== stealEmailDesignSkill.prompt_pack_sha256
  )
    issues.push({
      check: 'skill',
      message:
        'Load the installed steal-email-design skill and compute the hashes of its original SKILL.md and bundled v9 prompt pack.'
    })
  if (
    review.reference_sha256 !== input.reference.sha256 ||
    review.preview_sha256 !== input.previewSha256 ||
    review.canvas_width_px !== input.reference.width ||
    review.total_height_px !== input.reference.height
  )
    issues.push({
      check: 'visual',
      message:
        'Review the current reference image and exact GROS build preview.'
    })
  const last = review.sections.at(-1)
  if (
    review.sections.some((section, index) => {
      const previous = review.sections[index - 1]
      return (
        section.ordinal !== index + 1 ||
        section.top_px !== (previous?.bottom_px ?? 0) ||
        section.bottom_px <= section.top_px ||
        !section.map_check_passed ||
        (!input.requireWholeEmail && section.score < 90) ||
        section.major_or_critical_issues.length > 0
      )
    }) ||
    last?.bottom_px !== input.reference.height
  )
    issues.push({
      check: 'visual',
      message:
        'Finish the v9 map and compare every section. Repair major visual differences before submitting.'
    })
  if (input.requireWholeEmail) {
    const full = review.whole_email
    if (!full) {
      issues.push({
        check: 'visual',
        message:
          'Compare both full screenshots and include the whole_email review before submitting.'
      })
    } else {
      const score =
        (35 * full.section_order_and_rhythm +
          25 * full.hierarchy_and_typography +
          25 * full.artwork_and_product_layout +
          15 * full.spacing_and_details) /
        100
      if (score < minimumEmailFidelity)
        issues.push({
          check: 'visual',
          message: `The whole-email review scored ${score.toFixed(1)}/100. Resolve the recorded visual differences and reach at least ${minimumEmailFidelity}/100 before submitting.`
        })
    }
  }
  issues.push(...checkReviewedContent(review, input))
  return issues
}

/** FLOW-DESIGN-001: the review of a flow email, which copies no reference. */
export function checkFlowReview(
  review: z.infer<typeof flowReview>,
  input: {
    previewSha256: string
    imageIds: string[]
    /** Asked for a better version before: style never holds a draft. */
    improved?: boolean
  }
): DesignIssue[] {
  const issues: DesignIssue[] = []
  if (review.preview_sha256 !== input.previewSha256)
    issues.push({
      check: 'visual',
      message: 'Review the exact GROS preview of this email.'
    })
  const score =
    (30 * review.fits_the_moment +
      30 * review.matches_the_pack +
      25 * review.hierarchy_and_type +
      15 * review.spacing_and_details) /
    100
  if (score < minimumEmailFidelity && !input.improved)
    issues.push({
      check: 'visual',
      message: `The review scored ${score.toFixed(1)}/100. Improve what is weakest, preview it and submit the next version. GROS then takes it.`,
      allowed:
        'An email as well designed as the pack, in the store’s own brand.'
    })
  // Facts need no approval in a flow: content_flags and words on a picture
  // are kept with the design and never hold it (FLOW-OFFER-001).
  issues.push(...checkInspectedImages(review, input.imageIds))
  return issues
}

/**
 * FLOW-OFFER-001: a picture, some centred text and a button is not the look
 * of a pack of real emails. Counted, because a design scores itself kindly.
 */
export function checkFlowRichness(
  design: Pick<DesignSubmission, 'sections'> & { images: number }
): DesignIssue[] {
  const missing = [
    ...(design.sections.length < 4
      ? [`it has ${design.sections.length} sections and needs at least four`]
      : []),
    ...(design.images < 2
      ? ['it shows fewer than two different pictures besides the logo']
      : [])
  ]
  return missing.length
    ? [
        {
          check: 'visual',
          message: `This email is plainer than the design pack: ${missing.join(', and ')}. Look at the pack again, make it as rich, preview it and submit the next version. GROS then takes it.`
        }
      ]
    : []
}

function checkInspectedImages(
  review: Pick<SkillReview, 'images'>,
  imageIds: string[]
): DesignIssue[] {
  const inspected = new Map(
    review.images.map((image) => [image.asset_id, image])
  )
  if (
    inspected.size !== review.images.length ||
    inspected.size !== imageIds.length ||
    imageIds.some((id) => !inspected.get(id)?.inspected_at_render_size)
  )
    return [
      {
        check: 'images',
        message:
          'Inspect each used image in the finished preview, including product labels and any text printed around the packaging.'
      }
    ]
  return []
}

function checkReviewedContent(
  review: Pick<SkillReview, 'images' | 'content_flags'>,
  input: { imageIds: string[]; approvedClaims: readonly string[] }
): DesignIssue[] {
  const issues = checkInspectedImages(review, input.imageIds)
  const normalized = (text: string) =>
    text.toLowerCase().replace(/\s+/g, ' ').trim()
  const approved = new Set(input.approvedClaims.map(normalized))
  if (
    review.content_flags.length ||
    review.images.some((image) =>
      image.promotional_text.some((text) => !approved.has(normalized(text)))
    )
  )
    issues.push({
      check: 'claims',
      message:
        'Resolve the visual content flags. Replace images carrying promotional claims that are absent from the approved brief.'
    })
  return issues
}
