import { z } from 'zod'
/** Small browser-safe projection; never exposes a planner, catalog, image URL or account packet. */
export const cloneGateReportSchema = z
  .array(
    z.strictObject({
      gate: z.enum(['G1', 'G2', 'G3', 'G9']),
      sectionIds: z.array(z.string().max(120)).max(100),
      elementIds: z.array(z.string().max(200)).max(600),
      reason: z.string().max(2000),
      step: z.enum(['SLOT_MAPPER', 'COPY_FITTER', 'HUMAN'])
    })
  )
  .max(2000)
export type CloneGateReport = z.infer<typeof cloneGateReportSchema>
