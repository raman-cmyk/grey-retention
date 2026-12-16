import { z } from 'zod'
/** Small browser-safe projection; never exposes a planner, catalog, image URL or account packet. */
export const cloneGateReportSchema = z
  .array(
    z.strictObject({
      gate: z.enum([
        'G0',
        'G1',
        'G2',
        'G3',
        'G4',
        'G5',
        'G6',
        'G7',
        'G8',
        'G9',
        'G10'
      ]),
      sectionIds: z.array(z.string().max(120)).max(100),
      elementIds: z.array(z.string().max(200)).max(600),
      reason: z.string().max(2000),
      step: z.enum([
        'ANALYST',
        'SLOT_MAPPER',
        'COPY_FITTER',
        'DESIGNER',
        'BUILDER',
        'ART_GENERATOR',
        'EXPORTER',
        'HUMAN'
      ])
    })
  )
  .max(2000)
export type CloneGateReport = z.infer<typeof cloneGateReportSchema>
