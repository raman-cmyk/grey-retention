import { z } from 'zod'
import { draftSchema, workflowSchema } from './agent-contract'
import { workRefSchema } from './work-contract'
import { pilotSchema } from '@/features/autopilot/pilot'
import { ruleOfferSchema } from '@/features/brand-rules/words'
import { codeOfferSchema } from './code-offer'
import { closedOfferSchema } from './closed-offer'
import { dateOfferSchema } from './date-offer'
import { campaignUiSchema } from '@/features/campaign-workspace/contracts'

const short = z.string().max(500)
const link = z.object({
  label: short,
  href: z
    .string()
    .regex(/^\/(?!\/)[a-zA-Z0-9/?=&_%#.-]*$/)
    .max(500)
})
export const answerSchema = z.object({
  format: z.literal('gros-answer-v1'),
  blocks: z
    .array(
      z.discriminatedUnion('type', [
        z.object({ type: z.literal('text'), text: z.string().max(5000) }),
        z.object({
          type: z.literal('metrics'),
          items: z
            .array(
              z.object({ label: short, value: short, note: short.optional() })
            )
            .max(6)
        }),
        z.object({
          type: z.literal('table'),
          title: short,
          columns: z.array(short).min(1).max(8),
          rows: z.array(z.array(short).max(8)).max(25)
        }),
        z.object({
          type: z.literal('bars'),
          title: short,
          unit: short,
          items: z
            .array(
              z.object({
                label: short,
                value: z.number().finite().nonnegative()
              })
            )
            .max(12)
        }),
        z.object({
          type: z.literal('steps'),
          title: short,
          items: z.array(z.object({ label: short, detail: short })).max(8)
        }),
        z.object({ type: z.literal('links'), items: z.array(link).max(6) })
      ])
    )
    .min(1)
    .max(12),
  followUps: z.array(z.string().max(200)).max(3).optional(),
  source: z.string().max(500),
  draft: draftSchema.optional(),
  campaignUi: campaignUiSchema.optional(),
  artifacts: z.array(workRefSchema).max(1).optional(),
  work: z
    .array(
      z.object({ label: z.string().max(200), detail: z.string().max(350) })
    )
    .max(12)
    .optional(),
  actions: z.array(workflowSchema).max(2).optional(),
  /** PLAN-APPROVE-001: a new plan of GROS: it waits for the owner. */
  proposed: z.literal(true).optional().catch(undefined),
  /** The owner approved this plan; `month` when it is his plan of a month. */
  approved: z
    .object({
      month: z
        .string()
        .regex(/^\d{4}-\d{2}$/)
        .nullable()
    })
    .optional()
    .catch(undefined),
  /** BRAND-RULES-001: a hard rule GROS offers under this answer. */
  rule: ruleOfferSchema.optional().catch(undefined),
  /** GROS-SMART-002: a discount code to save, under this answer. */
  code: codeOfferSchema.optional().catch(undefined),
  /** GROS-SMART-008: a day to add to Holidays, under this answer. */
  event: dateOfferSchema.optional().catch(undefined),
  /** GROS-SMART-011: days to keep free of campaign emails. */
  closed: closedOfferSchema.optional().catch(undefined),
  /** ASK-CHAT-001: what he asked Autopilot to do; the app does it. */
  pilot: pilotSchema.optional().catch(undefined),
  /** He named closed days in words the app could not check. */
  closedHelp: z.literal(true).optional().catch(undefined)
})
export type RichAnswer = z.infer<typeof answerSchema>

export function readAnswer(body: string): RichAnswer | null {
  if (!body.startsWith('{')) return null
  try {
    const result = answerSchema.safeParse(JSON.parse(body))
    return result.success ? result.data : null
  } catch {
    return null
  }
}

export function answerPlainText(body: string) {
  const answer = readAnswer(body)
  if (!answer) return body
  return [
    ...answer.blocks.map((b) => {
      switch (b.type) {
        case 'text':
          return b.text
        case 'metrics':
          return b.items
            .map((i) => `${i.label}: ${i.value}${i.note ? ` (${i.note})` : ''}`)
            .join('\n')
        case 'table':
          return [
            b.title,
            b.columns.join(' | '),
            ...b.rows.map((r) => r.join(' | '))
          ].join('\n')
        case 'bars':
          return [
            b.title,
            ...b.items.map((i) => `${i.label}: ${i.value} ${b.unit}`)
          ].join('\n')
        case 'steps':
          return [
            b.title,
            ...b.items.map((i) => `${i.label}: ${i.detail}`)
          ].join('\n')
        case 'links':
          return b.items.map((i) => `${i.label}: ${i.href}`).join('\n')
      }
    }),
    ...(answer.draft
      ? [
          `${answer.draft.title}\nSubject: ${answer.draft.subject}\nPreview: ${answer.draft.preview}\n\n${answer.draft.body}`
        ]
      : []),
    ...(answer.artifacts?.map(
      (w) => `Saved ${w.kind}: ${w.title} (work ID: ${w.id})`
    ) ?? []),
    ...(answer.campaignUi?.type === 'plan'
      ? [
          answer.campaignUi.title,
          ...answer.campaignUi.campaigns.map(
            (c) => `${c.date} | ${c.title} | ${c.channel} | ${c.goal}`
          )
        ]
      : []),
    answer.source
  ].join('\n\n')
}
