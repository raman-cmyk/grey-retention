import { z } from 'zod'
import { angleKinds } from '@/features/angles/kinds'
import { letterKinds } from '@/features/letter/kind-list'
import { letterSchema } from '@/features/letter/letter'
import { emailFormats, emailTypes } from './plan'
import { sendTimeBases, timeStrengths } from './send-times'

/**
 * The shapes a run saves (`strategy_runs.pulse` and `.plan`), checked again
 * whenever they are read back: by the screen and by the job. A row of an
 * older or broken shape is shown as "could not be shown", never trusted.
 */
const isoDate = z.iso.date()
const words = z.string().max(600)
const kinds = z.enum([
  'offer',
  'launch',
  'bestseller',
  'stock',
  'result',
  'date'
])

export const storedOffer = z.object({
  id: z.string().min(1).max(120),
  code: z.string().regex(/^[A-Za-z0-9_-]{2,40}$/),
  percent: z.number().int().min(1).max(100),
  until: isoDate.nullable()
})

export const storedPulse = z.object({
  start: isoDate,
  end: isoDate,
  // Up to DSC-001's 200 codes per workspace.
  offers: z.array(storedOffer).max(200),
  leftOut: z.array(z.object({ code: z.string().max(40), why: words })).max(200),
  highlights: z
    .array(
      z.object({
        id: z.string().min(1).max(160),
        kind: kinds,
        fact: words,
        why: words
      })
    )
    .max(20),
  summary: words,
  source: z.enum(['agent', 'code']),
  /** True while the store data is the sample store (no reader yet). */
  sample: z.boolean().optional(),
  /** ONB-057b: made from the workspace's own data, not the sample store. */
  own: z.boolean().optional()
})

export const storedPlan = z.object({
  start: isoDate,
  end: isoDate,
  dropped: z.number().int().min(0),
  brief: z.array(z.unknown()).max(20),
  notes: z.array(words).max(10),
  source: z.object({
    brief: z.enum(['agent', 'code']),
    planner: z.enum(['agent', 'code']),
    critic: z.enum(['agent', 'skipped'])
  }),
  slots: z
    .array(
      z.object({
        date: isoDate,
        time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
        emailType: z.enum(emailTypes),
        // CAMP-NAME-001: the campaign's own short name, for the screens.
        title: z.string().max(120).optional().catch(undefined),
        // GROS-ASK-004: a whole brief of his with its name and reason to buy.
        angle: z.string().min(1).max(1000),
        // ANGLE-002: the owner's approved angle (an odd one is none).
        approvedAngle: z
          .object({
            id: z.uuid(),
            words,
            kind: z.enum(angleKinds),
            role: z.enum(['main', 'supporting', 'test']),
            only_for: words.nullable(),
            proof: words,
            layout: words.nullable(),
            how_to_show_it: words.nullable()
          })
          .optional()
          .catch(undefined),
        products: z
          .array(
            z.object({ id: z.string().max(120), title: z.string().max(200) })
          )
          .max(3),
        offer: z
          .object({
            id: z.string().max(120),
            code: z.string().max(40),
            percent: z.number().int().min(1).max(100)
          })
          .nullable(),
        audience: z.object({
          id: z.string().max(120),
          label: z.string().max(200),
          excluded: z
            .array(z.string().regex(/^[A-Za-z0-9]{1,32}$/))
            .max(5)
            .optional()
        }),
        // D26: a text email's slot says so; a designed one has none.
        format: z.enum(emailFormats).optional(),
        // GROS-ASK-001: the owner's message, when it is all the email says.
        ownerMessage: z.string().max(600).optional(),
        // GROS-ASK-003: the text email he read and approved.
        ownerLetter: letterSchema.optional(),
        // DST-PIC #24: a text email's kind.
        letterKind: z.enum(letterKinds).optional().catch(undefined),
        // PICK-97: why it has its send time (an odd one is none).
        timing: z
          .object({
            basis: z.enum(sendTimeBases),
            strength: z.enum(timeStrengths),
            othersTried: z.boolean(),
            best: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
            moved: z.boolean()
          })
          .optional()
          .catch(undefined),
        why: words,
        evidence: z
          .array(z.object({ id: z.string().max(160), fact: words }))
          .max(6)
      })
    )
    .max(10),
  /**
   * #33: the revenue goal of the window's month(s) when the plan was made.
   * A broken one is left out (the plan still shows), never trusted.
   */
  goal: z
    .array(
      z.object({
        month: isoDate,
        label: z.string().max(40),
        sentence: words,
        /** What this plan does toward it ("This plan has 5 emails in …"). */
        plan: words.optional(),
        pace: z.enum(['met', 'on_track', 'behind', 'missed', 'unknown'])
      })
    )
    .max(2)
    .optional()
    .catch(undefined),
  sample: z.boolean().optional(),
  own: z.boolean().optional()
})

export type StoredPulse = z.infer<typeof storedPulse>
export type StoredPlan = z.infer<typeof storedPlan>
