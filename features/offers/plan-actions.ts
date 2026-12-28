'use server'
import type { Route } from 'next'
import { revalidatePath } from 'next/cache'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { getServerEnvironment } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'
import { addDiscountCode, retireDiscountCode } from './actions'
import { discountCap } from './cap'
import { parseCode, parsePercent } from './fields'
import { livePopupOffers } from './page'
import {
  maxOfferLabel,
  neverDiscountGroups,
  offerWithinLimit,
  parseMoney,
  parseOfferLabel,
  readShopperOffers,
  shopperGroups,
  shopperOfferKinds,
  type GroupChoice,
  type ShopperOfferKind
} from './plan'
import { SupabaseOfferSource, usableNow } from './source'
import { givenBy } from './who'
import { storeProblem } from './words'

/**
 * POP-OFFER-202: the owner's (or an admin's) offers, from setup's Offers
 * step and Brand. Every write goes through its database command, which
 * checks the person, the limits and the revision again.
 */

export type OfferAnswer = {
  error?: string
  message?: string
  /** Errors under their field. */
  fields?: Record<string, string>
  /** Something live would change: the owner says yes first. */
  confirm?: string
  /** What was just added, so the screen can choose it. */
  added?: { code: string | null; label: string }
}

const editorsOnly = 'Only the owner or an admin can change offers.'
const tryAgain = 'Reload the page and try again.'

type Rpc = {
  rpc(
    fn: string,
    args: Record<string, unknown>
  ): PromiseLike<{
    data: unknown
    error: { code?: string; details?: string } | null
  }>
}

async function editorSession() {
  const context = await requireRequestContext('client')
  if (!['owner', 'admin'].includes(context.tenantRole))
    return { error: editorsOnly } as const
  const db = await createClient()
  if (!db || getServerEnvironment().AUTH_MODE === 'demo')
    return { error: 'Please sign in again.' } as const
  return { context, db, rpc: db as unknown as Rpc } as const
}

const refresh = () => {
  revalidatePath('/setup')
  revalidatePath('/brand')
  revalidatePath('/settings')
  revalidatePath('/popups', 'layout')
}

/** "Add": a percent code, or an offer with its words and what it costs. */
export async function addOffer(
  _state: OfferAnswer,
  form: FormData
): Promise<OfferAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const type = form.get('type')
  const fields: Record<string, string> = {}
  const typedCode = String(form.get('code') ?? '').trim()
  const code = parseCode(form.get('code'))
  const codeWords =
    'Enter the code exactly as it works in your store: 3 to 40 letters, numbers, - or _.'
  if (type === 'percent') {
    const percent = parsePercent(form.get('percent'), 1)
    if (percent === null)
      fields.percent = 'Enter a whole percent from 1 to 100.'
    if (!code) fields.code = codeWords
    if (Object.keys(fields).length) return { fields }
    const saved = await addDiscountCode({}, form)
    if (saved.error)
      return /end date/i.test(saved.error)
        ? { fields: { expires: saved.error } }
        : { fields: { code: saved.error } }
    refresh()
    return { added: { code, label: `${percent}% off` } }
  }
  if (!shopperOfferKinds.includes(type as ShopperOfferKind))
    return { error: tryAgain }
  const label = parseOfferLabel(form.get('label'))
  const cost = parseMoney(form.get('cost'))
  if (!label)
    fields.label = String(form.get('label') ?? '').includes('%')
      ? 'For a percent, choose Percent off above.'
      : `Say what they get in 2 to ${maxOfferLabel} letters, like “Free shipping”.`
  if (typedCode && !code) fields.code = codeWords
  if (cost === undefined || cost === null)
    fields.cost = 'Enter what one costs you. 0 is fine.'
  if (Object.keys(fields).length) return { fields }
  const { error } = await session.rpc.rpc('add_shopper_offer', {
    t: session.context.tenantId,
    kind: type,
    label,
    code,
    cost
  })
  if (error) {
    if (error.code === 'PT409')
      return error.details === 'duplicate_code'
        ? { fields: { code: `${code} is already in your offers.` } }
        : error.details === 'duplicate_offer'
          ? { fields: { label: 'You already added this one.' } }
          : { error: 'You have 50 offers. Remove one first.' }
    if (error.code === '42501') return { error: editorsOnly }
    return { error: 'The offer could not be added. Nothing was changed.' }
  }
  refresh()
  return { added: { code, label: label! } }
}

/** Takes an offer or code off the list. A live popup that gives it stops. */
export async function removeOffer(
  kind: 'code' | 'offer',
  id: string
): Promise<OfferAnswer> {
  if (!z.uuid().safeParse(id).success) return { error: tryAgain }
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const live = await livePopupOffers(session.db, session.context.tenantId)
  if (!live) return { error: 'Your popups could not be read. Try again.' }
  const giving = live.find((p) => givenBy(p).includes(id))
  if (giving)
    return {
      error: `Your live popup “${giving.name}” gives this. Give it another offer first.`
    }
  if (kind === 'code') {
    const form = new FormData()
    form.set('id', id)
    const done = await retireDiscountCode({}, form)
    if (done.error) return { error: done.error }
  } else {
    const { error } = await session.rpc.rpc('retire_shopper_offer', {
      offer_id: id
    })
    if (error)
      return {
        error:
          error.code === '42501'
            ? editorsOnly
            : 'The offer could not be removed. Nothing was changed.'
      }
  }
  refresh()
  return { message: 'Removed.' }
}

const planForm = z.object({
  from: z.enum(['setup', 'brand']),
  limitRevision: z.coerce.number().int().min(0),
  revision: z.coerce.number().int().min(0),
  visitor: z.union([
    z.literal('none'),
    z.string().regex(/^(code|offer):[0-9a-f-]{36}$/i)
  ])
})

/** "Confirm offers": the limits, the new visitor's offer and the rest. */
export async function saveOfferPlan(
  _state: OfferAnswer,
  form: FormData
): Promise<OfferAnswer> {
  const session = await editorSession()
  if ('error' in session) return { error: session.error }
  const { context, db } = session
  const t = context.tenantId
  const fields: Record<string, string> = {}
  const percent = parsePercent(
    typeof form.get('percent') === 'string'
      ? String(form.get('percent')).trim().replace(/\s*%$/, '')
      : null,
    0
  )
  if (percent === null) fields.percent = 'Enter a whole number from 0 to 100.'
  const maxCost = parseMoney(form.get('maxCost'))
  if (maxCost === undefined) fields.maxCost = 'Enter an amount, like 8.'
  if (!form.get('visitor'))
    fields.visitor = 'Choose what new visitors get, or No offer.'
  // Another offer for a group; empty: the same as a new visitor.
  const groups: GroupChoice[] = []
  for (const { key } of shopperGroups) {
    const picked = /^(code|offer):([0-9a-f-]{36})$/i.exec(
      String(form.get(key) ?? '')
    )
    if (!picked) continue
    const over = key === 'big_cart' ? parseMoney(form.get('over')) : null
    if (key === 'big_cart' && !over)
      fields.over = 'From how much is a cart big? Like 80.'
    groups.push({
      group: key,
      kind: picked[1] as 'code' | 'offer',
      id: picked[2]!,
      over: over ?? null
    })
  }
  if (Object.keys(fields).length) return { fields }
  const parsed = planForm.safeParse(Object.fromEntries(form))
  if (!parsed.success) return { error: tryAgain }
  const { from, limitRevision, revision, visitor } = parsed.data
  const [kind, id = null] = visitor.split(':')

  // A popup that is live now and would be above the new limits is turned
  // off by GROS's own check: said first, and only done on a yes.
  const [managed, shopper, live] = await Promise.all([
    new SupabaseOfferSource(db).managed(t),
    readShopperOffers(db, t),
    livePopupOffers(db, t)
  ])
  if (!managed || !shopper || !live)
    return { error: 'Your offers could not be read. Try again.' }
  const cap = discountCap({
    ...managed,
    maxDiscountPercent: percent!
  }).maxDiscountPercent!
  const allowed = (offerId: string) => {
    const code = managed.codes.find((c) => c.id === offerId)
    if (code) return usableNow(code) && code.percent <= cap
    const offer = shopper.offers.find((o) => o.id === offerId)
    return !!offer && offerWithinLimit(offer, maxCost ?? null)
  }
  const notAllowed = (offerId: string) => {
    const code = managed.codes.find((c) => c.id === offerId)
    const store = code ? storeProblem(code) : null
    return store
      ? `That code cannot be used: ${store}. Choose another.`
      : 'That one is above your limit. Raise the limit or choose another.'
  }
  if (id && !allowed(id)) return { fields: { visitor: notAllowed(id) } }
  const wrong = groups.find((g) => !allowed(g.id))
  if (wrong)
    return {
      fields: { [wrong.group]: notAllowed(wrong.id) }
    }
  const stops = live.filter((p) => givenBy(p).some((o) => !allowed(o)))
  if (stops.length && form.get('confirmed') !== 'yes') {
    const [stop] = stops
    const code = managed.codes.find(
      (c) => givenBy(stop!).includes(c.id) && !allowed(c.id)
    )
    const store = code ? storeProblem(code) : null
    return {
      confirm: `Your live popup “${stop!.name}” gives ${
        store
          ? `a code that cannot be used: ${store}`
          : 'an offer above this limit'
      }. GROS will turn it off.`
    }
  }
  const { error } = await session.rpc.rpc('save_offer_plan', {
    t,
    max_percent: percent,
    limit_revision: limitRevision,
    max_cost: maxCost,
    never_discount: neverDiscountGroups
      .map((g) => g.key)
      .filter((k) => form.getAll('never').includes(k)),
    visitor: kind,
    visitor_id: id,
    expected_revision: revision,
    // One the same as a new visitor's is no other offer.
    groups: groups.filter((g) => g.id !== id)
  })
  if (error) {
    if (error.code === 'PT409')
      return {
        error: 'Your offers changed in another window. Reload the page.'
      }
    if (error.code === '42501') return { error: editorsOnly }
    if (error.details === 'visitor_offer' || error.details === 'group_offer')
      return {
        error: 'One of these offers cannot be used now. Reload the page.'
      }
    return { error: 'Your offers could not be saved. Nothing was changed.' }
  }
  refresh()
  redirect((from === 'setup' ? '/setup' : '/brand?tab=offers') as Route)
}
