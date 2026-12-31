import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import type { SetupInput } from '@/features/campaign-workspace/setup-contract'
import { plannedSchema, studySchema, type AutopilotItem } from './contracts'
import { notFinalYet, waitingDrafts } from './drafts'
import { studyWords } from './study'

/** The draft GROS asks about now. */
export type DraftView = Pick<
  CampaignCard,
  | 'id'
  | 'title'
  | 'channel'
  | 'date'
  | 'time'
  | 'subject'
  | 'html'
  | 'text'
  | 'audienceLabel'
  | 'referenceCampaign'
  | 'href'
> & {
  /** Why it cannot be called final; null: it can. */
  notFinal: string | null
  /** What he sees; "final" is only for this version. */
  version: string | null
  canMove: boolean
  canDelete: boolean
  /** What a text email was made from, so GROS can write it again. */
  setup: SetupInput | null
}
export type AnswerView = {
  card: string
  title: string
  answer: 'final' | 'keep' | 'gros'
  wish: string | null
  /** Why GROS could not plan it yet. */
  problem: string | null
  /** GROS already planned it, so it cannot be taken back here. */
  used: boolean
}
export type UpcomingView = {
  key: string
  title: string
  date: string | null
  time: string | null
  format: 'Design' | 'Text'
  status: string
  why: string | null
  problem: string | null
  href: string | null
  /** Set: "Do not send" works right here. */
  stop: { item: string } | { card: string } | null
}
export type AutopilotView = {
  state: 'studying' | 'reviewing' | 'running'
  today: string
  study: string[]
  problem: string | null
  /** Something is being read, planned or made right now. */
  busy: boolean
  /** The server may not schedule in Klaviyo at all. */
  sendingOff: boolean
  draft: DraftView | null
  waiting: number
  answers: AnswerView[]
  upcoming: UpcomingView[]
  sent: { title: string; date: string; result: string | null }[]
}

const cardStatus = (card: CampaignCard) =>
  card.state === 'scheduled'
    ? 'Scheduled'
    : card.state === 'failed'
      ? 'Needs you'
      : card.state === 'working'
        ? card.referenceCampaign && !card.html
          ? 'Your Claude is designing it'
          : (card.statusLabel ?? 'Being made')
        : 'Ready, waiting for its last check'

const result = (card: CampaignCard) => {
  const { currency, revenue, openRate } = card.results ?? {}
  if (currency && /^[A-Z]{3}$/.test(currency) && revenue != null)
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0
    }).format(revenue)
  return openRate != null ? `${Math.round(openRate * 100)}% opened` : null
}

/** What the Autopilot chat shows, from the calendar and the saved answers. */
export function autopilotView(input: {
  state: AutopilotView['state']
  study: unknown
  problem: string | null
  cards: readonly CampaignCard[]
  items: readonly AutopilotItem[]
  today: string
  sendingOff: boolean
  versions?: Record<string, string>
  /** The draft on his screen: it stays there until he answers. */
  current?: string | null
}): AutopilotView {
  const { state, cards, items, today } = input
  const byId = new Map(cards.map((c) => [c.id, c]))
  const facts = studySchema.safeParse(input.study)
  const waiting = state === 'studying' ? [] : waitingDrafts(cards, items, today)
  const first = waiting.find((c) => c.id === input.current) ?? waiting[0]
  const goes = new Map(
    items
      .filter((i) => i.answer === 'final' || i.answer === 'planned')
      .map((i) => [i.card_id ?? i.id, i])
  )
  const planned = (item: AutopilotItem | undefined) => {
    const plan = plannedSchema.safeParse(item?.plan)
    return plan.success ? plan.data : null
  }
  const upcoming: UpcomingView[] = [
    // Not made yet.
    ...items.flatMap((i): UpcomingView[] => {
      const plan = planned(i)
      if (i.answer !== 'planned' || i.card_id || !plan || plan.date < today)
        return []
      return [
        {
          key: i.id,
          title: i.title,
          date: plan.date,
          time: plan.time,
          format: plan.format === 'text' ? 'Text' : 'Design',
          status:
            i.state === 'failed'
              ? 'Not made'
              : i.state === 'making'
                ? 'Being made'
                : 'Planned',
          why: plan.why || null,
          problem: i.error,
          href: null,
          stop: { item: i.id }
        }
      ]
    }),
    ...cards.flatMap((c): UpcomingView[] => {
      const item = goes.get(c.id)
      if (
        c.channel === 'sms' ||
        c.state === 'sent' ||
        (c.date && c.date < today) ||
        !(item || c.state === 'scheduled' || c.moving)
      )
        return []
      return [
        {
          key: c.id,
          title: c.setupTitle ?? c.title,
          date: c.date,
          time: c.time,
          format: c.channel === 'email_text' ? 'Text' : 'Design',
          status: cardStatus(c),
          why:
            planned(item)?.why ||
            (item?.answer === 'final' ? 'You said it is final.' : null),
          problem:
            c.state === 'failed'
              ? (c.statusLabel ?? 'Open it to see what it needs.')
              : null,
          href: c.href,
          // One in Klaviyo's hands is pulled back in its own window.
          stop:
            !item || c.state === 'scheduled' || c.state === 'working'
              ? null
              : item.answer === 'planned'
                ? { item: item.id }
                : { card: c.id }
        }
      ]
    })
  ].sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999'))
  return {
    state,
    today,
    study: facts.success ? studyWords(facts.data) : [],
    problem: input.problem,
    busy:
      state === 'studying' ||
      (state === 'running' &&
        (items.some(
          (i) =>
            i.answer === 'planned' &&
            (i.state === 'open' || i.state === 'making')
        ) ||
          upcoming.some((u) => byId.get(u.key)?.state === 'working'))),
    sendingOff: input.sendingOff,
    draft: first
      ? {
          id: first.id,
          title: first.setupTitle ?? first.title,
          channel: first.channel,
          date: first.date,
          time: first.time,
          subject: first.subject,
          html: first.html,
          text: first.text,
          audienceLabel: first.audienceLabel,
          referenceCampaign: first.referenceCampaign,
          href: first.href,
          notFinal: notFinalYet(first, today),
          version: input.versions?.[first.id] ?? null,
          canMove: first.move?.live === false,
          canDelete: Boolean(first.removal),
          setup: null
        }
      : null,
    waiting: waiting.length,
    answers: items.flatMap((i): AnswerView[] =>
      i.source === 'draft' &&
      i.card_id &&
      (i.answer === 'final' || i.answer === 'keep' || i.answer === 'gros') &&
      // Out or gone: nothing to change any more.
      byId.has(i.card_id) &&
      !['sent', 'scheduled'].includes(byId.get(i.card_id)!.state)
        ? [
            {
              card: i.card_id,
              title: i.title,
              answer: i.answer,
              wish: i.wish,
              problem: i.error,
              used: i.state === 'making' || i.state === 'made'
            }
          ]
        : []
    ),
    upcoming,
    sent: cards
      .filter((c) => c.state === 'sent' && c.date && c.channel !== 'sms')
      .sort((a, b) => b.date!.localeCompare(a.date!))
      .slice(0, 3)
      .map((c) => ({
        title: c.subject ?? c.title,
        date: c.date!,
        result: result(c)
      }))
  }
}

/** What GROS knows when the owner types in the chat below. */
export function autopilotContext(view: AutopilotView) {
  return [
    'The store is on Autopilot. This chat is its main place. The owner sees the lists below on his screen.',
    view.state === 'studying'
      ? 'GROS is reading the past campaigns.'
      : view.draft
        ? `GROS asks about the draft "${view.draft.title}" (${view.draft.date ?? 'no day'}): final, keep it in the strategy, or leave it to GROS. ${view.waiting} drafts wait for an answer. He changes it with the change button on that card.`
        : '',
    view.upcoming.length
      ? `Coming campaigns:\n${view.upcoming
          .slice(0, 20)
          .map(
            (u) =>
              `- ${u.date ?? 'no day'} ${u.time ?? ''} ${u.title} (${u.format}, ${u.status})${u.why ? `: ${u.why}` : ''}${u.problem ? ` Problem: ${u.problem}` : ''}`
          )
          .join('\n')}`
      : 'No coming campaigns yet.',
    'You cannot answer, stop or schedule a campaign from the text chat: say which button on the screen does it.'
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3500)
}
