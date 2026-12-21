import { z } from 'zod'
import { blockTypes, type BlockType } from '@/features/email/blocks/catalog'

/**
 * DES-V2-001: the planner's answer and the saved designer progress. Kept
 * free of server code so the checkpoint contract can use it.
 */

/** Every tested block but the footer (the compiler adds the footer). */
export const designerBlockTypes = blockTypes.filter(
  (t): t is Exclude<BlockType, 'footer'> => t !== 'footer'
) as [Exclude<BlockType, 'footer'>, ...Exclude<BlockType, 'footer'>[]]

const hexColour = z.string().regex(/^#[0-9a-fA-F]{6}$/)

export const designLookSchema = z.object({
  headingPx: z.number().int().min(20).max(56),
  bodyPx: z.number().int().min(14).max(20),
  button: z.enum(['solid', 'outline', 'text_link']),
  corners: z.number().int().min(0).max(32),
  notes: z.string().trim().max(300)
})

export const planSectionSchema = z.object({
  ordinal: z.number().int().min(1).max(40),
  purpose: z.string().trim().min(1).max(100),
  build: z.enum(['block', 'custom']),
  block: z.enum(designerBlockTypes).nullable(),
  content: z.string().trim().min(1).max(300),
  swap: z.string().trim().max(200),
  photos: z.array(z.string().trim().max(8)).max(4),
  products: z.array(z.string().trim().max(80)).max(4),
  background: hexColour.nullable()
})
export type PlanSection = z.infer<typeof planSectionSchema>

export const designPlanSchema = z.object({
  subject: z.string().trim().min(1).max(120),
  preview: z.string().trim().min(1).max(200),
  look: designLookSchema,
  sections: z.array(planSectionSchema).min(1).max(40),
  limitations: z.array(z.string().trim().max(200)).max(6)
})
export type DesignPlan = z.infer<typeof designPlanSchema>

/** A built section, kept until every section is built. */
export const builtSectionSchema = z.object({
  ordinal: z.number().int().min(1).max(40),
  purpose: z.string().trim().min(1).max(100),
  html: z.string().trim().min(1).max(20000),
  via: z.enum(['block', 'custom']),
  note: z.string().max(200)
})

/** Designer v2's saved progress inside the replica checkpoint. */
export const designerProgressSchema = z.object({
  plan: designPlanSchema,
  built: z.array(builtSectionSchema).max(40).default([]),
  /** Sections refused once, with why: rebuilt once more, then refused. */
  retries: z
    .array(
      z.object({
        ordinal: z.number().int().min(1).max(40),
        reason: z.string().max(300)
      })
    )
    .max(40)
    .default([]),
  /**
   * The planned photos' addresses by the id the plan used: ids are
   * numbered afresh on every read, so a photo tagged between steps must not
   * shift the plan onto another photo.
   */
  photos: z
    .array(z.object({ id: z.string().max(8), url: z.string().max(2000) }))
    .max(160)
    .default([]),
  /**
   * Sections sent back once to be written shorter because the whole email
   * was too long (never a second time).
   */
  shortened: z.array(z.number().int().min(1).max(40)).max(40).default([]),
  /** Section ordinals already refused twice (never a third paid try). */
  failed: z.array(z.number().int().min(1).max(40)).max(40).default([])
})
export type DesignerProgress = z.infer<typeof designerProgressSchema>
