import { z } from 'zod'
export const nativeFigmaLocationSchema = z
  .object({
    fileKey: z.string().regex(/^[A-Za-z0-9_-]{5,128}$/),
    frameId: z.string().regex(/^\d+:\d+$/),
    url: z.url()
  })
  .refine(
    (f) =>
      f.url ===
      `https://www.figma.com/design/${f.fileKey}?node-id=${f.frameId.replace(':', '-')}`
  )
export function nativeFigmaResultLink(value: unknown) {
  return nativeFigmaLocationSchema.safeParse(value).data?.url ?? null
}
