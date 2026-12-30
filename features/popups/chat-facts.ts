import 'server-only'
import { within } from '@/features/journey/live-edit/facts'
import {
  readPopupAlerts,
  readPopupAnswers,
  readPopupTests,
  type AnswerCounts,
  type BrandPopup,
  type PopupTests
} from './data'
import { areaWords, liftWords } from './experiment'
import { popupNumbers, stateWords, type PopupNumbers } from './page-model'

/**
 * GROS-SMART-006: what the popup's page shows about this popup, for its
 * chat: is it on, who saw it, who signed up, what they answered, what GROS
 * tested and what needs the owner. What could not be read is unknown, never
 * zero.
 */
type Db = Parameters<typeof readPopupTests>[0]

/** With fewer visitors one or two sign-ups change the rate too much. */
export const enoughVisitors = 100
/** Klaviyo may be slow; the owner waits for an answer. */
const waitMs = 5_000

/** Never half of an emoji: some AI providers refuse it. */
const cut = (text: string, max: number) => text.slice(0, max).toWellFormed()

const percent = (part: number, of: number) =>
  `${Math.round((part / of) * 1000) / 10}%`

export type PopupFacts = Record<string, unknown>

export async function popupFacts(
  db: Db,
  tenantId: string,
  popup: BrandPopup
): Promise<PopupFacts> {
  const read = <T>(work: Promise<T>) =>
    within(
      waitMs,
      work.catch(() => null)
    )
  const [numbers, answers, tests, alerts] = await Promise.all([
    read(popupNumbers(db, tenantId, popup)),
    read(readPopupAnswers(db, tenantId, popup.id)),
    read(readPopupTests(db, tenantId)),
    read(readPopupAlerts(db, tenantId, popup.id))
  ])
  const own = tests?.get(popup.id)
  return {
    state: stateWords(popup),
    // The popups GROS shows itself: the first visitor proves the line works.
    ...(popup.status === 'published' && !popup.klaviyo.formId
      ? {
          seen_on_store_since: popup.installedSeenAt?.slice(0, 10) ?? 'not yet'
        }
      : {}),
    results: resultsOf(popup, numbers),
    ...(alerts?.length
      ? { needs_attention: alerts.slice(0, 4).map((a) => a.message) }
      : {}),
    ...(answers?.length ? { what_they_answered: answered(answers) } : {}),
    ...(own ? testsOf(own) : {})
  }
}

function resultsOf(popup: BrandPopup, numbers: PopupNumbers | null) {
  const stats = numbers?.stats
  if (!stats) return 'could not be read now: unknown, not zero'
  const { views, submissions } = stats
  // Klaviyo shows this one and did not answer: GROS's own zero says nothing.
  if (popup.klaviyo.formId && numbers.from === 'gros' && !views && !submissions)
    return 'Klaviyo did not give the numbers now: unknown, not zero'
  if (!views && !submissions)
    return popup.status === 'draft'
      ? 'none yet: it was never on the store'
      : 'no visitor counted yet'
  const waiting = stats.held + stats.failed
  return {
    period:
      numbers.from === 'klaviyo'
        ? 'last 30 days'
        : 'all time, with every earlier version of this popup',
    saw_it: views,
    new_emails: submissions,
    // More sign-ups than views means that a count is missing.
    ...(views && submissions <= views
      ? { sign_up_rate: percent(submissions, views) }
      : {}),
    ...(views < enoughVisitors ? { too_few_visitors_to_judge: true } : {}),
    ...(waiting ? { emails_not_in_klaviyo_yet: waiting } : {})
  }
}

const answered = (all: AnswerCounts[]) =>
  all.slice(0, 6).map((q) => {
    const total = q.answers.reduce((n, a) => n + a.count, 0)
    return {
      question: cut(q.question, 80),
      people: total,
      answers: q.answers
        .filter((a) => a.count > 0)
        .slice(0, 6)
        .map((a) => ({
          answer: cut(a.answer, 60),
          people: a.count,
          share: percent(a.count, total)
        }))
    }
  })

const area = (key: string) =>
  areaWords[key as keyof typeof areaWords] ?? 'A change'

function testsOf(tests: PopupTests) {
  const lift = liftWords(tests.lifts)
  return {
    ...(tests.running
      ? {
          testing_now: {
            what: area(tests.running.area),
            change: cut(tests.running.summary, 200),
            since: tests.running.startedAt.slice(0, 10),
            saw_the_old: tests.running.viewsA,
            saw_the_new: tests.running.viewsB
          }
        }
      : {}),
    ...(tests.history.length
      ? {
          tested_before: tests.history.slice(0, 5).map((t) => ({
            what: area(t.area),
            change: cut(t.summary, 200),
            result:
              t.status === 'won'
                ? 'the new one won and stays'
                : t.status === 'lost'
                  ? 'the old one stayed'
                  : 'stopped without a winner',
            ended: t.endedAt.slice(0, 10),
            ...(t.viewsA && t.viewsB
              ? {
                  old: `${t.signupsA} of ${t.viewsA} signed up`,
                  new: `${t.signupsB} of ${t.viewsB} signed up`
                }
              : {})
          }))
        }
      : {}),
    ...(lift ? { sign_ups_from_tests: lift } : {})
  }
}
