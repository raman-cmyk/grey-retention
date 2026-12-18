import type { z } from 'zod'
import type { DesignIssue, stealSkillReview } from './contracts'
import { stealEmailDesignSkillName } from './skill'

export const stealEmailDesignSkill = {
  name: stealEmailDesignSkillName,
  entry_sha256:
    '2c57af6f1c0a7e0a99278a6b2b4126e51064ce428ae3c193ac6db34d1dfc9ab3',
  prompt_pack_sha256:
    '0363d32c75f8d9c8f8befd141854a27f6e0bec1b0cbe01f4ffdcc430e22426be'
} as const

type SkillReview = z.infer<typeof stealSkillReview>

export function checkStealSkillReview(
  review: SkillReview,
  input: {
    reference: { sha256: string; width: number; height: number }
    previewSha256: string
    imageIds: string[]
    approvedClaims: readonly string[]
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
        section.score < 90 ||
        section.major_or_critical_issues.length > 0
      )
    }) ||
    last?.bottom_px !== input.reference.height ||
    review.defining_details.some((detail) => !detail.present)
  )
    issues.push({
      check: 'visual',
      message:
        'Finish the v9 map and compare every section. Repair missing defining details and major visual differences before submitting.'
    })
  const inspected = new Map(
    review.images.map((image) => [image.asset_id, image])
  )
  if (
    inspected.size !== review.images.length ||
    inspected.size !== input.imageIds.length ||
    input.imageIds.some((id) => !inspected.get(id)?.inspected_at_render_size)
  )
    issues.push({
      check: 'images',
      message:
        'Inspect each used image in the finished preview, including product labels and any text printed around the packaging.'
    })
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
