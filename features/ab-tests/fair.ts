import {
  liftOf,
  probabilityBetter,
  splitZ,
  srmZ
} from '@/features/popups/experiment'
import type { AbGoal } from './contract'

/**
 * ABT-001: when a split in a flow has an answer. Pure. The maths is the
 * popups' own (features/popups/experiment.ts); the limits are stricter,
 * because a flow's test may be looked at every day for weeks, and each look
 * is one more chance to be fooled by luck. In a simulation of two equal
 * versions looked at daily, 95% named a false winner in up to half of the
 * tests, and 99.5% in under a tenth.
 */
export const flowMinPeople = 500
/** Orders (or clicks) of both sides together. */
export const flowMinGoals = 40
/** Two full weeks, so every weekday counts twice. */
export const flowMinDays = 14
/** The numbers reach back 90 days at most; a test ends before that. */
export const flowMaxDays = 84
export const flowSure = 0.995
/** A split this uneven is looked for from this many people. */
const splitFrom = 400

export type SideCount = {
  people: number
  goals: number
  /** What the side sold; null: not known. */
  sales: number | null
}
export type SideCounts = { a: SideCount; b: SideCount }

export type Verdict =
  /** `left`: what is still missing, in the owner's words. */
  | { state: 'running'; progress: number; left: string }
  | { state: 'answer'; winner: 'a' | 'b' | null; reason: string }
  | { state: 'ended'; reason: string }

export const goalWords: Record<AbGoal, string> = {
  orders: 'orders',
  clicks: 'clicks',
  signups: 'sign-ups'
}
const perPerson = ({ people, sales }: SideCount) =>
  people > 0 && sales !== null ? sales / people : null

export function judge(
  { a, b }: SideCounts,
  goal: AbGoal,
  startedAt: string | Date,
  now = new Date()
): Verdict {
  const days = (now.getTime() - new Date(startedAt).getTime()) / 86_400_000
  const fewest = Math.min(a.people, b.people)
  const goals = a.goals + b.goals
  if (a.people + b.people >= splitFrom && splitZ(a.people, b.people) > srmZ)
    return {
      state: 'ended',
      reason:
        'People were not split evenly, so these numbers cannot be compared.'
    }
  const enough =
    fewest >= flowMinPeople && goals >= flowMinGoals && days >= flowMinDays
  if (enough) {
    const arm = (s: SideCount) => ({ views: s.people, signups: s.goals })
    const better = probabilityBetter(arm(a), arm(b))
    const winner =
      better >= flowSure ? 'b' : better <= 1 - flowSure ? 'a' : null
    if (winner) {
      const [won, lost] = winner === 'b' ? [b, a] : [a, b]
      const lift = liftOf(arm(lost), arm(won))
      const [wonMoney, lostMoney] = [perPerson(won), perPerson(lost)]
      // A bigger discount can win orders and lose money.
      if (
        goal === 'orders' &&
        wonMoney !== null &&
        lostMoney !== null &&
        wonMoney < lostMoney
      )
        return {
          state: 'answer',
          winner: null,
          reason: `Version ${winner.toUpperCase()} got more orders, but less money per person. You choose.`
        }
      return {
        state: 'answer',
        winner,
        reason:
          lift > 0
            ? `Version ${winner.toUpperCase()} got ${Math.round(lift * 100)}% more ${goalWords[goal]} per person.`
            : `Version ${winner.toUpperCase()} got more ${goalWords[goal]} per person.`
      }
    }
  }
  if (days >= flowMaxDays)
    return enough
      ? {
          state: 'answer',
          winner: null,
          reason: 'No clear difference after 12 weeks.'
        }
      : {
          state: 'ended',
          reason: 'Not enough people in 12 weeks for a fair answer.'
        }
  const left =
    fewest < flowMinPeople
      ? `${fewest} of ${flowMinPeople} people per version`
      : goals < flowMinGoals
        ? `${goals} of ${flowMinGoals} ${goalWords[goal]}`
        : days < flowMinDays
          ? `Day ${Math.max(1, Math.ceil(days))} of ${flowMinDays}`
          : 'No clear difference yet'
  return {
    state: 'running',
    progress: Math.max(
      0,
      Math.min(
        1,
        fewest / flowMinPeople,
        goals / flowMinGoals,
        days / flowMinDays
      )
    ),
    left
  }
}
