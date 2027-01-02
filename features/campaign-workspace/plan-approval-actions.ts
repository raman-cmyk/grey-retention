'use server'

import { revalidatePath } from 'next/cache'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { answerSchema } from '@/features/gros/answer'
import { createClient } from '@/lib/supabase/server'
import { campaignPlanSchema } from './contracts'
import { shorterPlan } from './month-board'
import { isMonthChat, monthChatWords, planMonth } from './plan-approval'
import { planChanged, planIsCurrent } from './plan-version'

const inputSchema = z
  .object({
    chat: z.uuid(),
    request: z.uuid(),
    /** He read that the older ideas of this month are replaced. */
    replaces: z.boolean(),
    /** The message of the plan he sees. */
    version: z.uuid().optional(),
    plan: campaignPlanSchema
  })
  .strict()

/**
 * PLAN-APPROVE-001: the owner puts the plan he sees on his calendar. It is
 * saved in the same chat as the approved plan. Nothing is written, made in
 * Klaviyo or sent.
 */
export async function approvePlan(
  input: unknown
): Promise<{ approved: true } | { error: string }> {
  const context = await requireRequestContext('client')
  if (context.tenantRole !== 'owner')
    return { error: 'Only the workspace owner can approve a plan.' }
  const parsed = inputSchema.safeParse(input)
  if (!parsed.success) return { error: 'This plan could not be read.' }
  const db = await createClient()
  if (!db || process.env.AUTH_MODE === 'demo')
    return { error: 'Sign in to approve your plan.' }
  const { chat, request, plan, replaces, version } = parsed.data
  if (
    version &&
    !(await planIsCurrent(db, context.tenantId, chat, version, request))
  )
    return { error: planChanged }
  // The chat itself says if this is a plan of a whole month: only that one
  // replaces the older ideas of its month.
  const questions = await db
    .from('chat_messages')
    .select('body')
    .eq('tenant_id', context.tenantId)
    .eq('conversation_id', chat)
    .eq('role', 'user')
    .like('body', `%${monthChatWords}%`)
    .limit(5)
  if (questions.error)
    return { error: 'Your plan could not be approved. Try again.' }
  const month =
    replaces && isMonthChat(questions.data.map((q) => q.body))
      ? planMonth(plan.campaigns)
      : null
  const body = (campaigns: typeof plan.campaigns) =>
    JSON.stringify(
      answerSchema.parse({
        format: 'gros-answer-v1',
        blocks: [{ type: 'text', text: 'Your plan is on your calendar.' }],
        source: 'Approved by you.',
        campaignUi: { type: 'plan', title: plan.title, campaigns },
        approved: { month }
      })
    )
  let answer = body(plan.campaigns)
  if (answer.length > 7900)
    shorterPlan(
      plan.campaigns,
      () => answer.length <= 7900,
      (campaigns) => {
        answer = body(campaigns)
      }
    )
  if (answer.length > 7900) return { error: 'This plan is too long to save.' }
  const saved = await db.rpc('save_gros_read_reply', {
    t: context.tenantId,
    chat,
    request,
    question: 'I approve this plan.',
    answer,
    title: 'Campaign plan'
  })
  if (saved.error || !saved.data)
    return {
      error:
        saved.error?.code === '42501'
          ? 'This plan is not available to you.'
          : 'Your plan could not be approved. Try again.'
    }
  revalidatePath('/plan')
  return { approved: true }
}
