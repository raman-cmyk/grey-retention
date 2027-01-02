import type { ApprovedAngle } from '@/features/angles/pick'
import { storedPlan, storedPulse } from '@/features/strategy/stored'
import {
  setupPlanSummary,
  type SetupInput,
  type SetupPreview
} from './setup-contract'

/** Existing build contracts, including registered prompts, budgets, QA, leases and unknown-outcome handling. */
export function setupPlan(
  preview: SetupPreview,
  brief: string,
  /** ANGLE-002: the approved angle of each message that has one, by index. */
  angles: ReadonlyMap<number, ApprovedAngle> = new Map(),
  /** GROS-ASK-003: the text email he read and approved. */
  letter?: SetupInput['letter'],
  /** GROS-ASK-004: the brief is what he wants to say, also with a product. */
  message = false
) {
  const emails = preview.messages
    .filter((m) => !m.skipped && m.channel !== 'sms' && !m.reference)
    .sort((a, b) => a.date.localeCompare(b.date) || a.index - b.index)
  const groups: (typeof emails)[] = []
  for (const email of emails) {
    const last = groups.at(-1)
    if (
      !last ||
      last.length >= 10 ||
      Date.parse(email.date) - Date.parse(last[0]!.date) > 14 * 86400000
    )
      groups.push([email])
    else last.push(email)
  }
  return {
    batches: groups.map((group) => {
      const start = group[0]!.date,
        end = group.at(-1)!.date
      return {
        plan: storedPlan.parse({
          start,
          end,
          dropped: 0,
          own: true,
          sample: false,
          brief: [],
          notes: [],
          source: { brief: 'code', planner: 'code', critic: 'skipped' },
          slots: group.map((m) => ({
            date: m.date,
            time: m.time,
            emailType: preview.products.length ? 'launch' : 'reminder',
            title: m.title,
            angle: [
              `${m.title}: ${m.goal}${m.goal === brief ? '' : `. ${brief}`}`,
              angles.get(m.index)?.words
            ]
              .filter(Boolean)
              .join('. Reason to buy: ')
              .slice(0, 1000),
            approvedAngle: angles.get(m.index),
            products: preview.products,
            offer: preview.offer,
            audience: preview.audience,
            ...(m.channel === 'email_text' ? { format: 'text' } : {}),
            ...(m.channel === 'email_text' &&
            (message || !preview.products.length)
              ? { ownerMessage: brief }
              : {}),
            ...(letter && m.channel === 'email_text'
              ? { ownerLetter: letter }
              : {}),
            why: 'The campaign setup confirmed by the workspace owner.',
            evidence: []
          }))
        }),
        pulse: storedPulse.parse({
          start,
          end,
          offers: preview.offer ? [{ ...preview.offer, until: null }] : [],
          leftOut: [],
          highlights: [],
          summary: setupPlanSummary,
          source: 'code',
          own: true
        }),
        indexes: group.map((m) => m.index)
      }
    })
  }
}
