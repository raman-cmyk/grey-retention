import { z } from 'zod'

/**
 * ONB-CLIENT-001: one message from the website's Contact or Book a demo
 * form, checked on the server. The pages check the same things first, so a
 * person rarely meets these words.
 */
const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || undefined)
    .optional()

const shared = {
  name: z.string().trim().min(1).max(200),
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  website: optional(300)
}
export const websiteMessageSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('contact'),
    ...shared,
    message: z.string().trim().min(1).max(5000)
  }),
  z.object({
    kind: z.literal('demo'),
    ...shared,
    message: optional(5000),
    best_time: z.enum(['morning', 'afternoon', 'evening']),
    time_zone: optional(100)
  })
])
export type WebsiteMessage = z.infer<typeof websiteMessageSchema>

/** A field people never see; a robot that fills in everything fills it too. */
export const trapField = 'gros_extra'
