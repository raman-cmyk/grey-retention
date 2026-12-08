import { z } from 'zod'

export const replicaRequestSchema = z.object({
  source: z.enum(['library', 'attachment']),
  id: z.uuid(),
  title: z.string().trim().min(2).max(120),
  brief: z.string().trim().min(1).max(2000),
  plannedDate: z.iso.date().nullable()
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
    (v) => JSON.stringify(v).length <= 12000,
    'Keep the complete email under 12,000 characters.'
  )
export type ReplicaOutput = z.infer<typeof replicaOutputSchema>

export const replicaCheckpointSchema = z.object({
  request: replicaRequestSchema,
  attempt: z.number().int().min(0).max(1).default(0),
  inFlight: z.boolean().default(false),
  digest: z.string().nullable().default(null),
  candidate: replicaOutputSchema.nullable().default(null),
  issues: z.array(z.string().max(300)).max(20).default([])
})
