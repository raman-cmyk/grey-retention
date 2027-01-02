import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import type { SetupInput } from '@/features/campaign-workspace/setup-contract'
import { shortTitle } from '@/lib/plain-subject'
import { plannedSchema, studySchema, type AutopilotItem } from './contracts'
import { notFinalYet, waitingDrafts } from './drafts'
import { relookSchema, type HandChange } from './hands'
import { processSteps, type Step } from './process'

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
  /** His Claude is still making the design. */
  designing?: boolean
  /** Made and checked. */
  ready?: boolean
  /** Set: "Do not send" works right here. */
  stop: { item: string } | { card: string } | null
}
export type AutopilotView = {
  state: 'studying' | 'reviewing' | 'running'
  today: string
  /** The five steps, and where each one stands. */
  steps: Step[]
  problem: string | null
  /** Where the plan stands, while nothing is coming. */
  status: string | null
  /** Something is being read, planned or made right now. */
  busy: boolean
  /** The server may not schedule in Klaviyo at all. */
  sendingOff: boolean
  draft: DraftView | null
  waiting: number
  answers: AnswerView[]
  upcoming: UpcomingView[]
  sent: { title: string; date: string; result: string | null }[]
  /** AUTO-RELOOK-001: what GROS did after his last changes by hand. */
  relook?: RelookView | null
}
export type RelookView = {
  changes: HandChange[]
  out: { title: string; day: string | null; reason: string | null }[]
  /** The campaigns that came in their place. */
  added: { title: string; day: string | null }[]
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

/** Never only "needs attention": what stopped, and what he can do. */
const stoppedWords = (card: CampaignCard) =>
  card.statusLabel === 'Check provider status'
    ? 'Klaviyo did not answer, so I do not know if it is scheduled. Check it in Klaviyo.'
    : card.statusLabel === 'Needs review'
      ? 'The last check before sending stopped it. Open it to see why.'
      : card.referenceCampaign
        ? 'The design stopped before it was ready. Open it to start it again.'
        : 'It could not be made. Open it to try again, or tell me to skip it.'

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

export type PlanRun = {
  plannedAt: string | null
  /** When the worker may come again. */
  nextAt: string | null
  /** It is at work right now. */
  working: boolean
  timezone: string
  now: number
}
/** A new look at the days ahead comes this long after the last one. */
const planAgain = 20 * 3_600_000

const moment = (at: number, timezone: string) =>
  new Date(at).toLocaleString('en-US', {
    weekday: 'long',
    hour: 'numeric',
    minute: '2-digit',
    timeZone: timezone
  })

/** The worker may come, and has not: a look at the page then starts it. */
export const overdue = (run: PlanRun) =>
  !run.working && !!run.nextAt && Date.parse(run.nextAt) <= run.now

/** Never "I am planning" when nothing is being planned. */
function planStatus(run: PlanRun | undefined) {
  if (!run || run.working || !run.plannedAt)
    return 'I am planning the next 15 days now.'
  const next = Math.max(
    Date.parse(run.plannedAt) + planAgain,
    run.nextAt ? Date.parse(run.nextAt) : 0
  )
  return `I planned no campaign yet.${next > run.now ? ` I look again on ${moment(next, run.timezone)}.` : ''}`
}

/** The next look at the days ahead; null: it is looking, or about to. */
function lookAgain(run: PlanRun | undefined, problem: string | null) {
  if (!run || run.working || (!run.plannedAt && !problem)) return null
  const next = Math.max(
    run.plannedAt && !problem ? Date.parse(run.plannedAt) + planAgain : 0,
    run.nextAt ? Date.parse(run.nextAt) : 0
  )
  return next > run.now ? moment(next, run.timezone) : null
}

/** What went wrong, with the moment GROS tries again. */
function problemWords(problem: string | null, run: PlanRun | undefined) {
  if (!problem || !run?.nextAt || run.working) return problem
  const next = Date.parse(run.nextAt)
  return next > run.now
    ? `${problem.replace(/ I try again by myself\.$/, '')} I try again on ${moment(next, run.timezone)}.`
    : problem
}

/** Two days long: after that it is old news. */
const relookFor = 48 * 3_600_000
/** What is planned within this time after the look belongs to it. */
const plannedWith = 30 * 60_000

function relookOf(
  saved: unknown,
  items: readonly AutopilotItem[],
  now: number
): RelookView | null {
  const read = relookSchema.safeParse(saved)
  if (!read.success) return null
  const { at, changes, out } = read.data
  const from = Date.parse(at)
  if (!changes.length || now - from > relookFor) return null
  return {
    changes: changes.map((c) => ({ ...c, title: shortTitle(c.title) })),
    out: out.map((o) => ({ ...o, title: shortTitle(o.title) })),
    added: items.flatMap((i) => {
      const made = Date.parse(i.created_at ?? '')
      return i.answer === 'planned' && made >= from && made - from < plannedWith
        ? [{ title: shortTitle(i.title), day: i.day }]
        : []
    })
  }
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
  /** Why an email could not be made, by its card. */
  reasons?: Record<string, string>
  /** Failed emails GROS makes again by himself. */
  remaking?: ReadonlySet<string>
  /** Where the worker stands with this store. */
  run?: PlanRun
  /** The saved answer to his changes by hand. */
  relook?: unknown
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
          title: shortTitle(i.title),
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
      // Taken out, and Klaviyo did not confirm it: he has to know.
      const stillThere =
        c.state === 'failed' &&
        !!c.klaviyoCampaignId &&
        items.some((i) => i.card_id === c.id && i.answer === 'replaced')
      const again = c.state === 'failed' && !!input.remaking?.has(c.id)
      if (
        c.channel === 'sms' ||
        c.state === 'sent' ||
        (c.date && c.date < today) ||
        !(item || c.state === 'scheduled' || c.moving || stillThere)
      )
        return []
      return [
        {
          key: c.id,
          title: shortTitle(c.setupTitle ?? c.title),
          date: c.date,
          time: c.time,
          format: c.channel === 'email_text' ? 'Text' : 'Design',
          status: again ? 'Being made again' : cardStatus(c),
          why:
            planned(item)?.why ||
            (item?.answer === 'final' ? 'You said it is final.' : null),
          problem:
            c.state === 'failed' && !again
              ? (input.reasons?.[c.id] ?? stoppedWords(c))
              : null,
          href: c.href,
          ready:
            c.state === 'scheduled' ||
            (['ready', 'draft'].includes(c.state) && !!(c.html || c.text)),
          designing: c.state === 'working' && !!c.referenceCampaign && !c.html,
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
    steps: processSteps({
      state,
      read: facts.success ? facts.data.sent : null,
      problem: input.problem,
      planned: !!input.run?.plannedAt,
      again: lookAgain(input.run, input.problem),
      upcoming,
      sendingOff: input.sendingOff
    }),
    problem: problemWords(input.problem, input.run),
    status:
      state === 'running' && !upcoming.length && !input.problem
        ? planStatus(input.run)
        : null,
    busy:
      state === 'studying' ||
      (state === 'running' &&
        !!input.run &&
        (!input.run.plannedAt || input.run.working || overdue(input.run))) ||
      (state === 'running' &&
        (items.some(
          (i) =>
            i.answer === 'planned' &&
            (i.state === 'open' || i.state === 'making')
        ) ||
          upcoming.some(
            (u) =>
              byId.get(u.key)?.state === 'working' || input.remaking?.has(u.key)
          ))),
    sendingOff: input.sendingOff,
    relook:
      state === 'running' && input.run
        ? relookOf(input.relook, items, input.run.now)
        : null,
    draft: first
      ? {
          id: first.id,
          title: shortTitle(first.setupTitle ?? first.title),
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
              title: shortTitle(i.title),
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
        title: shortTitle(c.subject ?? c.title),
        date: c.date!,
        result: result(c)
      }))
  }
}

/** What GROS knows when the owner types. The ids are only for `pilot`. */
export function autopilotContext(
  view: AutopilotView,
  /** Your question, and the email it is about, are in front of him now. */
  facing = true
) {
  const draft = facing ? view.draft : null
  const words = (text: string, max: number) =>
    Array.from(text).slice(0, max).join('')
  const campaign = (u: UpcomingView) =>
    `- ${u.date ?? 'no day'} ${u.time ?? ''} ${words(u.title, 90)} (${u.format}, ${u.status})${u.stop ? ` id ${u.key}` : ' cannot be stopped from here: he opens it on Campaigns'}${u.why ? `: ${words(u.why, 110)}` : ''}${u.problem ? ` Problem: ${words(u.problem, 110)}` : ''}`
  const taken = view.answers.filter((a) => !a.used)
  return [
    'Autopilot is on: you run his campaigns. pilot works here.',
    view.state === 'studying'
      ? 'You are still reading his past campaigns. Nothing can be answered yet.'
      : draft
        ? `The draft on his screen, and the one he means with "it": "${words(draft.title, 120)}", id ${draft.id}, ${draft.channel === 'email_text' ? 'text email' : 'design'}, ${draft.date ?? 'no day'} ${draft.time ?? ''}, to ${draft.audienceLabel ?? 'nobody yet'}. ${draft.notFinal ? `It cannot be final: ${draft.notFinal}` : 'It is ready, and you asked him: shall I send it?'}${draft.canMove ? ' Its day can change with move.' : ''} ${view.waiting - 1} more drafts come after it, one at a time.`
        : !facing
          ? 'He is looking at something else now: no question of yours about a draft stands here, so his yes is about that, never final or finish.'
          : view.waiting
            ? `${view.state === 'reviewing' ? 'You asked him: shall I take over? His yes is finish. ' : ''}${view.waiting} older drafts wait and are not sent by themselves. He can look at them: drafts.`
            : view.state === 'reviewing'
              ? 'You asked him: shall I take over? His yes is finish.'
              : 'No draft waits for an answer.',
    view.status ?? '',
    view.problem ? `What stops you: ${view.problem}` : '',
    view.sendingOff
      ? 'Sending from GROS to Klaviyo is switched off on the server, so nothing goes out yet.'
      : '',
    view.upcoming.length
      ? `Coming campaigns:\n${view.upcoming.slice(0, 12).map(campaign).join('\n')}`
      : 'No coming campaigns.',
    taken.length
      ? `What he answered, can be undone:\n${taken
          .slice(0, 8)
          .map((a) => `- ${a.answer} "${words(a.title, 80)}" id ${a.card}`)
          .join('\n')}`
      : '',
    view.relook
      ? `After his own changes (${view.relook.changes
          .slice(0, 5)
          .map(
            (c) =>
              `${c.kind} "${words(c.title, 60)}"${c.day ? ` ${c.day}` : ''}`
          )
          .join('; ')}) you ${
          view.relook.out.length || view.relook.added.length
            ? `took out: ${
                view.relook.out
                  .slice(0, 5)
                  .map(
                    (o) =>
                      `"${words(o.title, 60)}" ${o.day ?? ''} (${o.reason ?? ''})`
                  )
                  .join('; ') || 'nothing'
              }; planned new: ${
                view.relook.added
                  .slice(0, 5)
                  .map((a) => `"${words(a.title, 60)}" ${a.day ?? ''}`)
                  .join('; ') || 'nothing'
              }.`
            : 'kept your plan as it was.'
        }`
      : '',
    view.sent.length
      ? `Sent: ${view.sent.map((s) => `${s.date} "${words(s.title, 80)}"${s.result ? ` ${s.result}` : ''}`).join('; ')}`
      : ''
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 3800)
}
