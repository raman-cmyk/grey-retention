'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { answerSchema } from '@/features/gros/answer'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'
import { campaignPlanSchema, maxPlanCampaigns } from './contracts'
import { searchLikeDesigns } from './design-search'
import type { CampaignDesign } from './design-model'
import { byDay, shorterPlan } from './month-board'
import { planChanged, planIsCurrent } from './plan-version'
import { campaignOpeningReference } from './reference-layout'

const saveSchema = z
  .object({
    chat: z.uuid(),
    request: z.uuid(),
    /** What he changed, in his words: "Moved “Winter sale” to Feb 12". */
    change: z.string().trim().min(1).max(300),
    /**
     * He approved this plan (or it was on his calendar already), so his own
     * change is on the calendar too. Null: it still waits for his approval.
     */
    approved: z
      .object({
        month: z
          .string()
          .regex(/^\d{4}-\d{2}$/)
          .nullable()
      })
      .nullable(),
    /** The message of the plan he changed. */
    version: z.uuid(),
    plan: campaignPlanSchema
  })
  .strict()

/**
 * CAMP-MONTH-001: a change he made in the list himself. It becomes the newest
 * plan of the same chat, so GROS, the calendar and every other screen read
 * one plan. No AI is used and nothing is created or sent.
 */
export async function saveMonthPlan(
  input: unknown
): Promise<{ saved: true } | { error: string }> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the owner can change the plan.' }
  const parsed = saveSchema.safeParse(input)
  if (!parsed.success)
    return { error: 'Check the name and the day of this email.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to save your plan.' }
  const { chat, request, change, approved, version, plan } = parsed.data
  if (!(await planIsCurrent(db, context.tenantId, chat, version, request)))
    return { error: planChanged }
  const answer = {
    format: 'gros-answer-v1' as const,
    blocks: [{ type: 'text' as const, text: 'Saved in your plan.' }],
    source: 'Your own change.',
    ...(approved ? { approved } : { proposed: true as const }),
    campaignUi: {
      type: 'plan' as const,
      title: plan.title,
      campaigns: byDay(plan.campaigns)
    }
  }
  const fits = () => JSON.stringify(answer).length <= 7900
  if (!fits())
    shorterPlan(answer.campaignUi.campaigns, fits, (campaigns) => {
      answer.campaignUi.campaigns = campaigns
    })
  if (!fits()) return { error: 'This plan is too long to save.' }
  const saved = await db.rpc('save_gros_read_reply', {
    t: context.tenantId,
    chat,
    request,
    question: change,
    answer: JSON.stringify(answerSchema.parse(answer)),
    title: 'Month plan'
  })
  if (saved.error || !saved.data)
    return {
      error:
        saved.error?.code === '42501'
          ? 'This plan is not available to you.'
          : 'Your change could not be saved. Try again.'
    }
  revalidatePath('/plan')
  return { saved: true }
}

const pickSchema = z
  .object({
    items: z
      .array(
        z
          .object({
            key: z.string().max(20),
            reference: z.uuid().nullable(),
            words: z.string().max(300)
          })
          .strict()
      )
      .min(1)
      .max(maxPlanCampaigns),
    /** Designs other emails of this plan already have. */
    taken: z.array(z.uuid()).max(maxPlanCampaigns)
  })
  .strict()

export type PlanDesign = Pick<CampaignDesign, 'id' | 'subject' | 'html'>

/**
 * A design for every email of the plan: the one that is chosen, or else the
 * best match that no other email of this plan has. Both go through the same
 * access checks as the design gallery.
 */
export async function planDesigns(
  input: unknown
): Promise<{ designs: Record<string, PlanDesign | null> } | { error: string }> {
  const context = await requireRequestContext('client')
  const parsed = pickSchema.safeParse(input)
  if (!parsed.success) return { error: 'The designs could not be read.' }
  const service = createServiceClient() ?? undefined
  const designs: Record<string, PlanDesign | null> = {}
  const found = new Map<string, CampaignDesign[]>()
  let failed = 0
  // A few at a time: each one reads the library and whole emails.
  const queue = [...parsed.data.items]
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let one = queue.shift(); one; one = queue.shift()) {
        if (one.reference) {
          const original = await campaignOpeningReference(
            context.tenantId,
            one.reference,
            service
          ).catch(() => null)
          designs[one.key] = original && {
            id: original.id,
            subject: original.subject,
            html: originalPreviewHtml(original.html)
          }
          if (designs[one.key]) continue
        }
        const result = await searchLikeDesigns(one.words)
        if (result.error) failed++
        found.set(
          one.key,
          result.items.filter((d) => d.channel === 'email_design')
        )
      }
    })
  )
  const used = new Set([
    ...parsed.data.taken,
    ...Object.values(designs).flatMap((d) => d?.id ?? [])
  ])
  for (const { key } of parsed.data.items) {
    const items = found.get(key)
    if (!items) continue
    const pick = items.find((d) => !used.has(d.id)) ?? items[0]
    if (pick) used.add(pick.id)
    designs[key] = pick
      ? { id: pick.id, subject: pick.subject, html: pick.html }
      : null
  }
  if (failed && failed === parsed.data.items.length)
    return { error: 'Your designs could not be read just now.' }
  return { designs }
}
