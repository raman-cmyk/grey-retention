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
  created_at?: string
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

/** Old plans of one month on top of each other: the newest of them. */
export type StackedPlans = { month: string; chat: string; plan: CampaignPlan }

/** Approve plan exists since then: a later plan without a mark waits too. */
const approvalsSince = Date.parse('2026-12-31T00:00:00Z')
const beforeApprovals = (message: PlanMessage) =>
  Date.parse(message.created_at ?? '') < approvalsSince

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
 * month. Plans from before there was an approval stay where they were;
 * `stacked` names the months with several of them, so the owner can keep only
 * the newest one himself.
 */
export function calendarPlans(
  messages: readonly PlanMessage[],
  owners: ReadonlySet<string>,
  /** Chats of Plan my month: their old plans are tries at a whole month. */
  monthChats: ReadonlySet<string> = new Set()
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
  const tries = new Map<string, StackedPlans & { chats: number }>()
  for (const message of messages) {
    const chat = message.conversation_id
    const answer = readAnswer(message.body)
    const ui = answer?.campaignUi
    if (!answer || ui?.type !== 'plan') continue
    const month = planMonth(ui.campaigns)
    const approved = byOwner(message, owners) ? answer.approved : undefined
    if (
      !approved &&
      (answer.proposed || answer.approved || !beforeApprovals(message))
    ) {
      const key = `${chat}|${month}`
      if (!asked.has(key) && !settled.has(key) && !replaced.has(month))
        waiting.push({ chat, count: ui.campaigns.length, month })
      asked.add(key)
      continue
    }
    if (!approved) {
      if (legacy.has(chat)) continue
      legacy.add(chat)
      if (monthChats.has(chat)) {
        const newest = tries.get(month)
        if (newest) newest.chats++
        else if (!replaced.has(month))
          tries.set(month, {
            month,
            chat,
            plan: { title: ui.title, campaigns: ui.campaigns },
            chats: 1
          })
      }
    }
    // An older version of the same plan: an email he moved out of it or took
    // away never comes back.
    if (settled.has(`${chat}|${month}`)) continue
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
  const stacked: StackedPlans[] = [...tries.values()].flatMap(
    ({ chats, ...newest }) => (chats > 1 ? [newest] : [])
  )
  return { plans, waiting, stacked }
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
