import { z } from 'zod'
import { designerProgressSchema } from './designer/plan-schema'

export const replicaOutputMaxBytes = 48000
// Leave room for JSONB serialization below the existing 60 KB storage guard.
export const replicaDraftMaxBytes = 58000
export type ReplicaDesign = {
  subject: string
  preview: string
  html: string
  links: string[]
}

export const replicaRequestSchema = z.object({
  source: z.enum(['library', 'attachment']),
  id: z.uuid(),
  title: z.string().trim().min(2).max(120),
  brief: z.string().trim().min(1).max(2000),
  plannedDate: z.iso.date().nullable(),
  selection: z
    .object({
      productIds: z.array(z.string().min(1).max(120)).min(1).max(3),
      offerCode: z.string().max(40).nullable()
    })
    .strict()
    .optional()
})
export type ReplicaRequest = z.infer<typeof replicaRequestSchema>

export const replicaOutputSchema = z
  .object({
    subject: z.string().trim().min(1).max(120),
    preview: z.string().trim().min(1).max(200),
    sections: z
      .array(
        z.object({
          ordinal: z.number().int().min(1).max(40),
          purpose: z.string().trim().min(1).max(100),
          html: z.string().trim().min(1).max(10000)
        })
      )
      .min(1)
      .max(40),
    limitations: z.array(z.string().max(200)).max(6)
  })
  .refine(
    (v) =>
      new TextEncoder().encode(JSON.stringify(v)).byteLength <=
      replicaOutputMaxBytes,
    'Keep the complete email response under 48,000 UTF-8 bytes.'
  )
export type ReplicaOutput = z.infer<typeof replicaOutputSchema>

export const replicaCheckpointSchema = z.object({
  request: replicaRequestSchema,
  attempt: z.number().int().min(0).max(1).default(0),
  inFlight: z.boolean().default(false),
  digest: z.string().nullable().default(null),
  storeDigest: z.string().nullable().optional(),
  candidate: replicaOutputSchema.nullable().default(null),
  issues: z.array(z.string().max(300)).max(20).default([]),
  /** DES-V2-001: the plan and the sections built so far. */
  designer: designerProgressSchema.nullable().optional(),
  /** DES-V2-001: Designer v2 was refused; this build uses one call. */
  designerOff: z.boolean().optional(),
  engine: z.literal('claude_html').optional(),
  claudeStarted: z.boolean().optional()
})
