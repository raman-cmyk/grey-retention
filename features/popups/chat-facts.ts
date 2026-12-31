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
import { liftWords } from './experiment'
import { areaName, cut, percent, signUps, stateWords } from './fact-words'
import { popupNumbers, type PopupNumbers } from './page-model'

/**
 * GROS-SMART-006: what the popup's page shows about this popup, for its
 * chat: is it on, who saw it, who signed up, what they answered, what GROS
 * tested and what needs the owner. What could not be read is unknown, never
 * zero.
 */
type Db = Parameters<typeof readPopupTests>[0]

/** Klaviyo may be slow; the owner waits for an answer. */
const waitMs = 5_000

const unknown = 'could not be read now: unknown, not zero'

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
    read(readPopupAnswers(db, tenantId, popup.id, true)),
    read(readPopupTests(db, tenantId, true)),
    read(readPopupAlerts(db, tenantId, popup.id, true))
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
    // "None" is an answer; a failed read is not.
    needs_attention: !alerts
      ? unknown
      : alerts.length
        ? alerts.slice(0, 4).map((a) => a.message)
        : 'nothing',
    what_they_answered: !answers
      ? unknown
      : answers.length
        ? answered(answers)
        : 'no answers yet',
    ...(!tests
      ? { tests: unknown }
      : own && (own.running || own.history.length)
        ? testsOf(own)
        : { tests: 'none so far' })
  }
}

function resultsOf(popup: BrandPopup, numbers: PopupNumbers | null) {
  const stats = numbers?.stats
  if (!stats) return unknown
  const { views, submissions } = stats
  // Klaviyo shows this one and did not answer: GROS's own zero says nothing.
  if (popup.klaviyo.formId && numbers.from === 'gros' && !views && !submissions)
    return 'Klaviyo did not give the numbers now: unknown, not zero'
  if (!views && !submissions)
    return popup.status === 'draft'
      ? 'none yet: it was never on the store'
      : numbers.from === 'klaviyo'
        ? 'nothing counted in the last 30 days'
        : 'no visitor counted yet'
  const waiting = stats.held + stats.failed
  return {
    period:
      numbers.from === 'klaviyo'
        ? 'last 30 days'
        : 'all time, with every earlier version of this popup',
    ...signUps(views, submissions),
    ...(waiting ? { emails_not_in_klaviyo_yet_all_time: waiting } : {})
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

function testsOf(tests: PopupTests) {
  const lift = liftWords(tests.lifts)
  return {
    ...(tests.running
      ? {
          testing_now: {
            what: areaName(tests.running.area),
            change: cut(tests.running.summary, 200),
            since: tests.running.startedAt.slice(0, 10),
            // Counted before the popup opens: some left first.
            could_have_seen_the_old: tests.running.viewsA,
            could_have_seen_the_new: tests.running.viewsB
          }
        }
      : {}),
    ...(tests.history.length
      ? {
          tested_before: tests.history.slice(0, 5).map((t) => ({
            what: areaName(t.area),
            change: cut(t.summary, 200),
            result:
              t.area === 'offer'
                ? `${cut(t.reason, 160)} The popup keeps its offer until he chooses another one.`
                : t.status === 'won'
                  ? 'the new one won and stays'
                  : t.status === 'lost'
                    ? 'the old one stayed'
                    : 'stopped without a winner',
            ended: t.endedAt.slice(0, 10),
            ...(t.viewsA && t.viewsB
              ? {
                  old: `${t.signupsA} of ${t.viewsA} who could have seen it signed up`,
                  new: `${t.signupsB} of ${t.viewsB} who could have seen it signed up`
                }
              : {})
          }))
        }
      : {}),
    ...(lift ? { sign_ups_from_tests: lift } : {})
  }
}
