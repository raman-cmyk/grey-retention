import type { Angle } from './view'
import type { AngleKind } from './kinds'
import { angleKey, angleProblem } from './words'

/**
 * ANGLE-002: which approved angle an email gets. Code decides, never an AI:
 * who and which product are known, then the angle, then the offer and the
 * design. Pure, so every rule here is tested on its own.
 */

/** Of every ten emails: the main angle, the supporting ones, a test. */
export const angleShares = { main: 0.5, supporting: 0.3, test: 0.2 } as const
export type AngleRole = keyof typeof angleShares
const roleOrder = ['main', 'supporting', 'test'] as const
/** The mix is kept over this many of the latest emails with an angle. */
const mixOver = 10

/** The design that suits an angle, by what the angle rests on. */
export const angleLayouts: Record<
  AngleKind,
  {
    layout: 'breakdown' | 'comparison' | 'reviews' | 'plain_letter'
    how: string
  } | null
> = {
  ingredients: {
    layout: 'breakdown',
    how: 'Break the product down: what it is made of and what each part does.'
  },
  replaces: {
    layout: 'comparison',
    how: 'Compare what it replaces with the product, side by side. Name kinds of products, never another brand.'
  },
  reviews: {
    layout: 'reviews',
    how: 'Let real customer reviews carry the email. Use only reviews GROS gives you.'
  },
  founder: {
    layout: 'plain_letter',
    how: 'Write it as a plain letter from the founder, with little design.'
  },
  other: null
}

/** Any other email of the brand, sent or planned, on the same time line. */
export type AngledEmail = {
  /** Null: it has no send date yet. */
  at: string | null
  /** Its angle; null when it is known to have none. */
  angleId: string | null
  /** GROS picked it, so it counts in the mix. */
  picked: boolean
}
export type EmailToAngle = {
  sendAt: string | null
  /** The segment's name; null when it is not known. */
  audience: string | null
  /** The lead product's title. */
  product: string | null
}

/** Best proven first: one main angle, then supporting ones, then tests. */
export function angleRoles(ranked: readonly Angle[]) {
  const [main, ...rest] = ranked
  const roles = new Map<string, AngleRole>()
  if (!main) return roles
  roles.set(main.id, 'main')
  const unproven = rest.filter((a) => !a.bySales)
  // Always something to test, and with three angles something to support.
  const tests = new Set(
    (unproven.length === 0
      ? rest.slice(1).slice(-1)
      : unproven.length === rest.length
        ? rest.length > 1
          ? unproven.slice(1)
          : unproven
        : unproven
    ).map((a) => a.id)
  )
  for (const a of rest) roles.set(a.id, tests.has(a.id) ? 'test' : 'supporting')
  return roles
}

const small = new Set(
  'a an and are as at by for from in into is it its of on or our people person customer customers buyer buyers shopper shoppers someone anyone everyone that the their them they this those to who whose with you your new only'.split(
    ' '
  )
)
/** The words that matter, singular: "New moms with babies" is mom, baby. */
const keyWords = (text: string) => singular(angleKey(text).split(' '))
const singular = (words: string[]) =>
  words
    .filter((w) => [...w].length > 1 && !small.has(w))
    .map((w) =>
      /[^s]ies$/.test(w) && w.length > 4
        ? `${w.slice(0, -3)}y`
        : /(?:ch|sh|x|ss)es$/.test(w)
          ? w.slice(0, -2)
          : /[^su]s$/.test(w) && w.length > 3
            ? w.slice(0, -1)
            : w
    )
/** A name that leaves these people out, or adds others to them. */
const leavesOut =
  /\b(?:not|non|no|never|without|except|but|excl\w*|minus|un\w*subscribed|suppress\w*)\b/i
const addsOthers =
  /\b(?:all|any|anyone|everyone|everybody|entire|whole|and|or|plus)\b|[&+/]/i
/** What a segment's name may add about the same people: how active they are. */
const activity = new Set(
  'active bought click clicked clicker day email engaged engagement klaviyo last list month open opened opener past purchased purchaser recent repeat segment subscriber vip week year'.split(
    ' '
  )
)
const isNew = (text: string) => angleKey(text).split(' ').includes('new')

/**
 * A niche angle goes only to a segment whose own name says the same people
 * and no others. Every other segment is broad: also one GROS does not know.
 */
export function nicheFits(niche: string | null, audience: string | null) {
  if (!niche) return true
  const people = keyWords(niche)
  if (!audience || !people.length || leavesOut.test(audience)) return false
  if (addsOthers.test(audience) && !addsOthers.test(niche)) return false
  if (isNew(niche) && !isNew(audience)) return false
  const named = keyWords(audience)
  return (
    people.every((w) => named.includes(w)) &&
    named.every((w) => people.includes(w) || activity.has(w) || /^\d/.test(w))
  )
}

/** "One pan replaces five pots": only the part about the product itself. */
const beforeReplaced = (words: string) =>
  words.split(
    /\b(?:replac(?:e|es|ing)|instead of|not|no|without|beats?|better than|unlike|does the (?:job|work) of|ditch|skip)\b/i
  )[0]!
const packs = new Set(
  'bar bottle box bundle collection duo gift jar kit pack refill sample set size stick tin travel trio tube'.split(
    ' '
  )
)
/**
 * What a title says the product is, its last word: "Iron Pan Set (10 inch) -
 * Black" is a pan. What it is made of ("iron") says nothing about its kind.
 */
const productType = (title: string) =>
  keyWords(title.split(/\s[-–—|:]\s|[([,]|\s(?:for|with|in|by)\s/i)[0]!)
    .filter((w) => !/\d/.test(w) && !packs.has(w))
    .slice(-1)

/**
 * An angle about one kind of product ("The only pan you need") never sells
 * another kind (a kettle). One that names no kind the store sells fits all.
 */
export function productFits(
  words: string,
  product: string | null,
  catalog: readonly string[]
) {
  if (!product) return true
  const kinds = new Set(catalog.flatMap(productType))
  const named = keyWords(beforeReplaced(words)).filter((w) => kinds.has(w))
  const title = new Set(keyWords(product))
  return !named.length || named.some((w) => title.has(w))
}

const hour = 3_600_000
/** Emails this close together are one moment for whoever gets both. */
const together = 12 * hour

/** By date; an email without one yet counts as the newest. */
const later = (a: string | null, b: string | null) =>
  a === b ? 0 : a === null ? 1 : b === null ? -1 : Date.parse(a) - Date.parse(b)

/** The angles of the emails right before, beside and right after this one. */
export function neighbourAngles(
  sendAt: string | null,
  timeline: readonly AngledEmail[]
) {
  // Without a date it follows the email decided last, the first listed.
  if (sendAt === null) {
    const last = timeline[0]?.angleId
    return new Set(last ? [last] : [])
  }
  const at = Date.parse(sendAt)
  const others = timeline
    .map((e) => ({ at: Date.parse(e.at ?? ''), id: e.angleId }))
    .filter((e) => Number.isFinite(e.at))
  const before = Math.max(
    ...others.filter((e) => e.at < at - together).map((e) => e.at)
  )
  const after = Math.min(
    ...others.filter((e) => e.at > at + together).map((e) => e.at)
  )
  return new Set(
    others.flatMap((e) =>
      e.id &&
      (Math.abs(e.at - at) <= together ||
        (e.at <= before && e.at >= before - together) ||
        (e.at >= after && e.at <= after + together))
        ? [e.id]
        : []
    )
  )
}

export type PickedAngle = { angle: Angle; role: AngleRole }

/**
 * The one approved angle for an email, or null when none may be used: then
 * the email is made as it is without approved angles. Never the angle of the
 * email before or after it, never a niche angle for a broad segment, and
 * about 50% main, 30% supporting and 20% test over the latest emails.
 */
export function pickAngle(input: {
  /** Best proven first; only the approved ones are used. */
  angles: readonly Angle[]
  email: EmailToAngle
  /** Every other email of the brand, without this one: the last decided first. */
  timeline: readonly AngledEmail[]
  /** The titles of what the store sells. */
  catalog: readonly string[]
  /** Kept when it still may be used: the same email made again. */
  keep?: string | null
  /** The design can carry it; missing: any design can be chosen. */
  suits?: (angle: Angle) => boolean
}): PickedAngle | null {
  const { email, timeline } = input
  const approved = input.angles.filter(
    (a) => a.state === 'approved' && !angleProblem(a.words)
  )
  const roles = angleRoles(approved)
  const next = neighbourAngles(email.sendAt, timeline)
  const usable = approved.filter(
    (a) =>
      !next.has(a.id) &&
      nicheFits(a.niche, email.audience) &&
      productFits(a.words, email.product, input.catalog) &&
      (input.suits?.(a) ?? true)
  )
  const of = (angle: Angle): PickedAngle => ({
    angle,
    role: roles.get(angle.id)!
  })
  const kept = usable.find((a) => a.id === input.keep)
  if (kept) return of(kept)
  const used = timeline
    .filter((e) => e.picked && e.angleId && roles.has(e.angleId))
    .sort((a, b) => later(b.at, a.at))
  const recent = used.slice(0, mixOver - 1)
  const owed = (role: AngleRole) =>
    angleShares[role] * (recent.length + 1) -
    recent.filter((e) => roles.get(e.angleId!) === role).length
  const role = roleOrder
    .filter((r) => usable.some((a) => roles.get(a.id) === r))
    .sort((a, b) => owed(b) - owed(a))[0]
  if (!role) return null
  // `used` is newest first: the longer ago, the higher.
  const ago = (a: Angle) => {
    const i = used.findIndex((e) => e.angleId === a.id)
    return i < 0 ? used.length : i
  }
  // Within a role the one not used for longest, then the best proven.
  return of(
    usable
      .filter((a) => roles.get(a.id) === role)
      .sort((a, b) => ago(b) - ago(a))[0]!
  )
}

const refuses =
  /\b(?:not|no|never|without|instead of|avoid|stop|skip|drop|don['’]?t)\b/i

/**
 * The approved angle a text holds, word for word or nearly, or null. "Don't
 * say one pan replaces five pots" names none; a refusal of something else
 * in another sentence changes nothing.
 */
export function angleNamed(text: string, angles: readonly Angle[]) {
  const sentences = text.split(/[\n;!?]|\.(?=\s|$)/)
  // Whole first: an angle may be two sentences itself.
  const holds = (a: Angle, near: boolean) => {
    const own = angleKey(a.words)
    const words = keyWords(a.words)
    return [text, ...sentences].some((said, i) => {
      const found = near
        ? words.length > 2 &&
          i > 0 &&
          words.every((w) => keyWords(said).includes(w))
        : ` ${angleKey(said)} `.includes(` ${own} `)
      return found && (refuses.test(a.words) || !refuses.test(said))
    })
  }
  const approved = angles.filter((a) => a.state === 'approved')
  return (
    approved.find((a) => holds(a, false)) ??
    // "One pan that replaces five pots": all that matters is there.
    approved.find((a) => holds(a, true)) ??
    null
  )
}

/**
 * The next angles in the order of their emails, for a plan whose segments
 * and products are not chosen yet: only those that fit everyone.
 */
export function nextAngles(
  angles: readonly Angle[],
  timeline: readonly AngledEmail[],
  count: number
) {
  const soFar = [...timeline]
  const start = Math.max(0, ...soFar.map((e) => Date.parse(e.at ?? '') || 0))
  return Array.from({ length: count }, (_, i) => {
    const sendAt = new Date(start + (i + 1) * 24 * hour).toISOString()
    const id =
      pickAngle({
        angles,
        email: { sendAt, audience: null, product: null },
        timeline: soFar,
        catalog: []
      })?.angle.id ?? null
    soFar.push({ at: sendAt, angleId: id, picked: true })
    return id
  })
}

/** What the writer and the designer get. */
export type ApprovedAngle = {
  id: string
  words: string
  kind: AngleKind
  role: AngleRole
  /** The people it is for; null when it fits every customer. */
  only_for: string | null
  /** The brand's own numbers behind it: never for the email itself. */
  proof: string
  layout: string | null
  how_to_show_it: string | null
}
export const approvedAngle = ({ angle, role }: PickedAngle): ApprovedAngle => ({
  id: angle.id,
  words: angle.words,
  kind: angle.kind,
  role,
  only_for: angle.niche,
  proof: angle.proof,
  layout: angleLayouts[angle.kind]?.layout ?? null,
  how_to_show_it: angleLayouts[angle.kind]?.how ?? null
})
