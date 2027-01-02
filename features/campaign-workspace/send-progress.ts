import { z } from 'zod'
import { letterSchema } from '@/features/letter/letter'
import { ruleOfferSchema } from '@/features/brand-rules/words'
import type { SendTalk } from './send-chat'

export type SendProgress = SendTalk & {
  version: 1
  request: string
  design: string | null
  check: number
  autoBuild: boolean
}

const question = z.enum([
  'topic',
  'products',
  'offer',
  'message',
  'audience',
  'date',
  'detail'
])
/** UI checkpoints are data only. Build authorization and all source checks stay on the server. */
export const sendProgressSchema: z.ZodType<SendProgress> = z
  .object({
    version: z.literal(1),
    request: z.uuid(),
    step: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    beside: z.union([z.literal(2), z.literal(3)]).optional(),
    design: z.uuid().nullable(),
    check: z.number().int().nonnegative(),
    autoBuild: z.boolean(),
    answers: z.object({
      topic: z.enum(['sale', 'new', 'stock', 'holiday', 'other']).nullable(),
      plan: z
        .array(
          z.object({
            about: z.enum(['products', 'offer', 'audience', 'date', 'detail']),
            question: z.string().max(1000),
            options: z.array(z.string().max(300)).max(20),
            must: z.literal(true).optional()
          })
        )
        .max(20),
      asked: z.array(z.string().max(1000)).max(50),
      designWords: z.array(z.string().max(200)).max(30),
      productIds: z.array(z.string().max(120)).max(3),
      offer: z.string().max(40).nullable().optional(),
      newCode: z
        .object({
          code: z.string().max(40),
          percent: z.string().max(20),
          expires: z.string().max(100)
        })
        .optional(),
      audience: z.string().max(120),
      message: z.string().max(600),
      date: z.iso.date().nullable(),
      time: z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/),
      channel: z.enum(['email_design', 'email_text']),
      title: z.string().max(120).optional(),
      who: z.string().max(500).optional(),
      audienceRules: z
        .object({
          who: z.array(z.string().max(1000)).max(30),
          not: z.array(z.string().max(1000)).max(30)
        })
        .optional(),
      letter: letterSchema.optional(),
      holiday: z
        .object({ name: z.string().max(300), date: z.iso.date() })
        .optional()
    }),
    products: z
      .array(
        z.object({
          id: z.string().max(120),
          title: z.string().max(200),
          image: z.string().max(2000).optional(),
          unitsSold90d: z.number().optional(),
          pushedFirst: z.boolean().optional()
        })
      )
      .max(3),
    log: z
      .array(
        z.union([
          z.object({
            answer: question,
            heard: z.literal(true).optional(),
            asked: z.string().max(1000).optional()
          }),
          z.object({
            from: z.enum(['you', 'gros']),
            text: z.string().max(8000),
            quick: z.literal(true).optional(),
            rule: ruleOfferSchema.optional()
          })
        ])
      )
      .max(200),
    chat: z.uuid().nullable(),
    ask: z
      .object({
        request: z.uuid(),
        text: z.string().max(1000),
        turn: z.uuid().nullable(),
        detail: z.literal(true).optional()
      })
      .nullable(),
    rewrite: z.object({ id: z.uuid(), ask: z.string().max(1000) }).nullable()
  })
  .strict()
  .transform((value) => ({
    ...value,
    answers: { ...value.answers, offer: value.answers.offer }
  }))
