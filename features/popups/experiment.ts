/**
 * POP-AUTO-103 (owner decision 3): how GROS decides a popup test. Pure.
 *
 * Arm a is the live popup, arm b one challenger. "Views" here are exposed
 * visitors: counted once per visitor when the embed puts them in an arm on
 * a page where the popup may show, before timing or the teaser decide when
 * it opens, so every kind of test compares sign-ups per exposed visitor.
 * Each arm's sign-up rate gets a Beta(1 + sign-ups, 1 + views − sign-ups) belief, and the
 * probability that b is better is read from the two (normal approximation,
 * accurate at these sample sizes). Rules:
 * - a winner needs at least `minViews` views in each arm, at least
 *   `minDays` days, and a probability of at least 95% either way;
 * - guardrail: from `guardViews` views per arm, a challenger that is
 *   clearly worse (probability at most 1%) is stopped at once, and the
 *   visitors who saw it go back to the live popup;
 * - after `maxDays` with no clear answer the live popup is kept;
 * - sample-ratio check: visitors are split half and half; from
 *   `2 × guardViews` visitors, a split that far from even (|z| > `srmZ`)
 *   means the counting went wrong, so the test stops and the live popup
 *   stays.
 */

export const minViews = 500
export const minDays = 7
export const guardViews = 200
export const maxDays = 28
export const winProbability = 0.95
export const guardProbability = 0.01
/** About one chance in 10,000 for a fair half-and-half split. */
export const srmZ = 3.89

/** How far the arms' visitor counts are from a half-and-half split (z). */
export function splitZ(viewsA: number, viewsB: number) {
  const n = viewsA + viewsB
  return n > 0 ? Math.abs(viewsA - n / 2) / Math.sqrt(n / 4) : 0
}

export type Arm = { views: number; signups: number }
export type Counts = {
  viewsA: number
  signupsA: number
  viewsB: number
  signupsB: number
}

const arm = (views: number, signups: number): Arm => ({
  views: Math.max(0, Math.floor(views)),
  signups: Math.max(0, Math.min(Math.floor(signups), Math.floor(views)))
})

/** The standard normal distribution function (Abramowitz–Stegun 7.1.26). */
export function normalCdf(z: number): number {
  const t = 1 / (1 + 0.3275911 * (Math.abs(z) / Math.SQRT2))
  const y =
    1 -
    ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) *
      t +
      0.254829592) *
      t *
      Math.exp(-(z * z) / 2)
  return z >= 0 ? (1 + y) / 2 : (1 - y) / 2
}

/** P(b's sign-up rate > a's), from Beta(1+s, 1+v−s) beliefs. */
export function probabilityBetter(a: Arm, b: Arm): number {
  const belief = ({ views, signups }: Arm) => {
    const alpha = 1 + signups
    const beta = 1 + views - signups
    const n = alpha + beta
    return { mean: alpha / n, variance: (alpha * beta) / (n * n * (n + 1)) }
  }
  const x = belief(arm(a.views, a.signups))
  const y = belief(arm(b.views, b.signups))
  return normalCdf((y.mean - x.mean) / Math.sqrt(x.variance + y.variance))
}

export const rate = ({ views, signups }: Arm) =>
  views > 0 ? signups / views : 0

/** b's relative lift over a ("+12%" = 0.12), 0 without data. */
export function liftOf(a: Arm, b: Arm): number {
  const base = rate(a)
  return base > 0 ? rate(b) / base - 1 : 0
}

export type Decision =
  | { action: 'continue'; progress: number; probability: number }
  | {
      action: 'promote' | 'keep' | 'stop'
      probability: number
      lift: number
      reason: string
    }

export function decide(
  counts: Counts,
  startedAt: string | Date,
  now = new Date()
): Decision {
  const a = arm(counts.viewsA, counts.signupsA)
  const b = arm(counts.viewsB, counts.signupsB)
  const days = (now.getTime() - new Date(startedAt).getTime()) / 86_400_000
  const fewest = Math.min(a.views, b.views)
  const probability = probabilityBetter(a, b)
  const lift = liftOf(a, b)
  if (a.views + b.views >= 2 * guardViews && splitZ(a.views, b.views) > srmZ)
    return {
      action: 'stop',
      probability,
      lift,
      reason:
        'Visitors were not split evenly between the two versions, so GROS stopped the test and kept your version.'
    }
  if (fewest >= guardViews && probability <= guardProbability)
    return {
      action: 'stop',
      probability,
      lift,
      reason:
        'The new version got clearly fewer sign-ups, so GROS stopped it early.'
    }
  if (fewest >= minViews && days >= minDays) {
    if (probability >= winProbability)
      return {
        action: 'promote',
        probability,
        lift,
        reason: 'The new version got more sign-ups.'
      }
    if (probability <= 1 - winProbability)
      return {
        action: 'keep',
        probability,
        lift,
        reason: 'Your current version got more sign-ups.'
      }
  }
  if (days >= maxDays)
    return {
      action: 'keep',
      probability,
      lift,
      reason:
        'No clear difference after four weeks, so GROS kept your current version.'
    }
  return {
    action: 'continue',
    probability,
    progress: Math.max(0, Math.min(1, fewest / minViews, days / minDays))
  }
}

/** The order GROS tests in (owner decision 3's allowed changes). */
export const testOrder = [
  'headline',
  'photo',
  'button',
  'timing',
  'teaser'
] as const
export type TestArea = (typeof testOrder)[number]

export const areaWords: Record<TestArea, string> = {
  headline: 'Headline',
  photo: 'Photo',
  button: 'Button',
  timing: 'Timing',
  teaser: 'Teaser'
}

/** An area by name; the owner's own tests of two offers are one too. */
export const areaLabel = (key: string): string =>
  key === 'offer' ? 'Offer' : (areaWords[key as TestArea] ?? 'A change')

/** The areas to try next, in order, after the last one tested. */
export function nextAreas(last: TestArea | null): TestArea[] {
  const from = last ? (testOrder.indexOf(last) + 1) % testOrder.length : 0
  return [...testOrder.slice(from), ...testOrder.slice(0, from)]
}

/** "+X% since launch": the won tests' lifts, compounded. */
export function liftSinceLaunch(lifts: readonly number[]): number {
  return (
    lifts
      .filter((l) => Number.isFinite(l))
      .reduce((total, l) => total * (1 + l), 1) - 1
  )
}

/** "Testing now: Headline, 40% done", for a running test. */
export function testingWords(
  running: { area: string; startedAt: string; viewsA: number; viewsB: number },
  now = new Date()
): string {
  const days =
    (now.getTime() - new Date(running.startedAt).getTime()) / 86_400_000
  const done = Math.max(
    0,
    Math.min(
      1,
      Math.min(running.viewsA, running.viewsB) / minViews,
      days / minDays
    )
  )
  const area = areaLabel(running.area)
  return `Testing now: ${area}, ${Math.floor(done * 100)}% done`
}

/** "+12% since launch", or null before any win. */
export function liftWords(lifts: readonly number[]): string | null {
  const total = liftSinceLaunch(lifts)
  if (!lifts.length || total <= 0) return null
  return `+${Math.round(total * 100)}% since launch`
}
