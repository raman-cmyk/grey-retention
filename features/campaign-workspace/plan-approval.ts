import { readAnswer } from '@/features/gros/answer'
import { unpackQuestion } from '@/features/gros/message-context'
import type { CampaignPlan } from './contracts'

type Planned = CampaignPlan['campaigns'][number]
/** A saved chat message that can hold a plan, newest first. */
export type PlanMessage = {
  id: string
  conversation_id: string
  body: string
  actor_id?: string | null
  evidence?: unknown
}
export type WaitingPlan = {
  chat: string
  count: number
  month: string
  /** From Plan my month, so it opens there. Any other plan opens in GROS. */
  wholeMonth?: boolean
}
/** What every chat of Plan my month carries (`openingContext`). */
export const monthChatWords = 'Help me plan campaigns for '

const monthOf = (date: string) => date.slice(0, 7)
/** The month most of its emails are in; the earlier one when equal. */
export function planMonth(campaigns: readonly Planned[]) {
  const counts = new Map<string, number>()
  for (const { date } of [...campaigns].sort((a, b) =>
    a.date.localeCompare(b.date)
  ))
    counts.set(monthOf(date), (counts.get(monthOf(date)) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0]![0]
}

/** The chat was opened with Plan my month, by its own saved context. */
export const isMonthChat = (questions: readonly string[]) =>
  questions.some((body) =>
    unpackQuestion(body).context?.includes(monthChatWords)
  )

/** Written by an owner's own press: never by GROS or by a member. */
const byOwner = (message: PlanMessage, owners: ReadonlySet<string>) =>
  !!message.actor_id &&
  owners.has(message.actor_id) &&
  !!message.evidence &&
  typeof message.evidence === 'object' &&
  'source' in message.evidence &&
  message.evidence.source === 'workspace_read'

/**
 * PLAN-APPROVE-001: only a plan the owner approved is on his calendar. A newer
 * plan of the same chat waits, and the approved one stays until he approves
 * the change. Approving a month replaces the ideas of older plans for that
 * month. Plans from before there was an approval stay where they were.
 */
export function calendarPlans(
  messages: readonly PlanMessage[],
  owners: ReadonlySet<string>
) {
  const plans: {
    message: string
    chat: string
    campaigns: { campaign: Planned; index: number }[]
  }[] = []
  const waiting: WaitingPlan[] = []
  /** Months a newer whole-month approval has settled, for every chat. */
  const replaced = new Set<string>()
  /** What a newer plan of the same chat has settled: "chat|month". */
  const settled = new Set<string>()
  const asked = new Set<string>()
  const legacy = new Set<string>()
  for (const message of messages) {
    const chat = message.conversation_id
    const answer = readAnswer(message.body)
    const ui = answer?.campaignUi
    if (!answer || ui?.type !== 'plan') continue
    const month = planMonth(ui.campaigns)
    const approved = byOwner(message, owners) ? answer.approved : undefined
    if (!approved && (answer.proposed || answer.approved)) {
      const key = `${chat}|${month}`
      if (!asked.has(key) && !settled.has(key) && !replaced.has(month))
        waiting.push({ chat, count: ui.campaigns.length, month })
      asked.add(key)
      continue
    }
    if (!approved) {
      if (legacy.has(chat)) continue
      legacy.add(chat)
    }
    plans.push({
      message: message.id,
      chat,
      campaigns: ui.campaigns
        .map((campaign, index) => ({ campaign, index }))
        .filter(
          ({ campaign: { date } }) =>
            !replaced.has(monthOf(date)) &&
            !settled.has(`${chat}|${monthOf(date)}`)
        )
    })
    for (const { date } of ui.campaigns) settled.add(`${chat}|${monthOf(date)}`)
    if (approved?.month) replaced.add(approved.month)
  }
  return { plans, waiting }
}

/** In one chat, oldest first: only the newest plan of a month can be approved. */
export function newestPlans(messages: readonly { id: string; body: string }[]) {
  const newest = new Map<string, string>()
  for (const { id, body } of messages) {
    const ui = readAnswer(body)?.campaignUi
    if (ui?.type === 'plan') newest.set(planMonth(ui.campaigns), id)
  }
  return new Set(newest.values())
}
