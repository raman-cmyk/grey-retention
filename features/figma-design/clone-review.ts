import sharp from 'sharp'
import { runAgent } from '@/features/agents/runtime'
import type { AiImage } from '@/lib/providers/contracts'
import { cloneParallel, CloneStages } from './clone-loop'
import {
  cloneVisualReviewer,
  cloneWholeReviewer,
  cloneRepairPlanner,
  type RepairInput
} from './clone-review-agents'
import {
  assertQualityCoverage,
  repairPlanSchema,
  sectionReviewSchema,
  wholeReviewSchema,
  imageDigest,
  type SectionMetrics
} from './clone-quality'

type Context = Parameters<typeof runAgent>[2]
const image = (bytes: Buffer): AiImage => ({
  mediaType: 'image/png',
  base64: bytes.toString('base64')
})
export type ReviewSection = {
  sectionId: string
  reference: Buffer
  render: Buffer
  sideBySide: Buffer
  heatmap: Buffer
  metrics: SectionMetrics
  distinctiveDetails: string[]
  gaps: string[]
}
/** Uses the existing prompt resolver, model settings, usage ledger and run log via context. */
export async function reviewNativeClone(
  input: {
    round: number
    sections: ReviewSection[]
    fullReference: Buffer
    fullRender: Buffer
  },
  context: Context,
  stages: CloneStages
) {
  const reviews = await cloneParallel(input.sections, async (section) => {
    // Bind every judgment to the real crop bytes, not just a caller's section label.
    const digests = [
      section.reference,
      section.render,
      section.sideBySide,
      section.heatmap
    ].map(imageDigest)
    return stages.run(
      `review:${input.round}:${section.sectionId}`,
      {
        digests,
        metrics: section.metrics,
        details: section.distinctiveDetails,
        gaps: section.gaps
      },
      sectionReviewSchema,
      async () => {
        const result = await runAgent(
          cloneVisualReviewer,
          {
            sectionId: section.sectionId,
            images: [
              image(section.reference),
              image(section.render),
              image(section.sideBySide),
              image(section.heatmap)
            ],
            metrics: section.metrics,
            distinctiveDetails: section.distinctiveDetails,
            gaps: section.gaps
          },
          {
            ...context,
            callerKey: `${context.callerKey}:review:${input.round}:${section.sectionId}`
          }
        )
        if (!result.ok)
          throw Error('clone_visual_review_unresolved:' + result.code)
        if (result.provider === 'fake')
          throw Error('clone_live_review_requires_real_provider')
        if (
          result.output.sectionId !== section.sectionId ||
          result.output.details.length !== section.distinctiveDetails.length ||
          section.distinctiveDetails.some(
            (detail) =>
              result.output.details.filter((d) => d.detail === detail)
                .length !== 1
          )
        )
          throw Error('clone_review_detail_coverage')
        return result.output
      }
    )
  })
  const sectionIds = input.sections.map((s) => s.sectionId)
  // A small overview preserves scrolling rhythm; full-resolution section pairs retain details.
  const overview = await Promise.all(
    [input.fullReference, input.fullRender].map((bytes) =>
      sharp(bytes, { limitInputPixels: 32000000 })
        .resize({ width: 300 })
        .png()
        .toBuffer()
    )
  )
  const final = await stages.run(
    `whole:${input.round}`,
    {
      digests: [input.fullReference, input.fullRender].map(imageDigest),
      sectionIds
    },
    wholeReviewSchema,
    async () => {
      const result = await runAgent(
        cloneWholeReviewer,
        {
          sectionIds,
          images: [
            ...overview.map(image),
            image(input.fullReference),
            image(input.fullRender)
          ]
        },
        { ...context, callerKey: `${context.callerKey}:whole:${input.round}` }
      )
      if (!result.ok)
        throw Error('clone_whole_review_unresolved:' + result.code)
      if (result.provider === 'fake')
        throw Error('clone_live_review_requires_real_provider')
      if (
        result.output.issues.some(
          (issue) => !sectionIds.includes(issue.sectionId)
        )
      )
        throw Error('clone_whole_review_unknown_section')
      return result.output
    }
  )
  const metrics = input.sections.map((s) => s.metrics)
  return {
    metrics,
    reviews,
    whole: final,
    quality: assertQualityCoverage(sectionIds, metrics, reviews, final)
  }
}
export function planNativeRepairs(
  input: RepairInput,
  context: Context,
  stages: CloneStages
) {
  return stages.run(
    `repair-plan:${input.round}`,
    input,
    repairPlanSchema,
    async () => {
      const result = await runAgent(cloneRepairPlanner, input, {
        ...context,
        callerKey: `${context.callerKey}:repair:${input.round}`
      })
      if (!result.ok) throw Error('clone_repair_plan_unresolved:' + result.code)
      if (result.provider === 'fake')
        throw Error('clone_live_repair_requires_real_provider')
      return result.output
    }
  )
}
