import { z } from 'zod'
export const inspectedAssetsSchema = z.array(
  z.object({
    image: z.object({ mediaType: z.literal('image/jpeg'), base64: z.string() }),
    assets: z.array(
      z.object({
        url: z.url(),
        label: z.string(),
        column: z.int(),
        row: z.int(),
        available: z.boolean().optional(),
        metadata: z.record(z.string(), z.json()).optional()
      })
    )
  })
)
