import 'server-only'
import { z } from 'zod'
import { madeCodeDocument, makeCodeDocument } from './documents'
import { ShopifyError } from './errors'
import type { ShopifyStore } from './key-store'
import { readCodes, type CodeNow } from './reads'

export type NewCode = {
  /** 3 to 40 letters, numbers, - or _, checked by the caller. */
  code: string
  /** Whole percent off, 1 to 100. */
  percent: number
  /** ISO time it stops working; null: no end. */
  endsAt: string | null
}

const made = z.object({
  discountCodeBasicCreate: z.object({
    codeDiscountNode: z.object({ id: z.string() }).nullish(),
    userErrors: z.array(z.object({ code: z.string().nullish() }))
  })
})

/** Shopify keeps whole seconds. */
const second = (at: string | null) =>
  at === null ? null : Math.floor(Date.parse(at) / 1000)
const isThis = (now: CodeNow | undefined, wanted: NewCode) =>
  now?.state === 'active' &&
  now.percent === wanted.percent &&
  second(now.endsAt) === second(wanted.endsAt)

const forAll = z.object({
  codeDiscountNodeByCode: z.object({
    codeDiscount: z.object({
      appliesOncePerCustomer: z.literal(true),
      usageLimit: z.null(),
      minimumRequirement: z.null(),
      context: z.object({ __typename: z.literal('DiscountBuyerSelectionAll') }),
      customerGets: z.object({
        items: z.object({ __typename: z.literal('AllDiscountItems') })
      })
    })
  })
})

/**
 * OFFER-CODES-001: makes one percent-off code in the store: on every
 * product, for every customer, once each, not together with other discounts.
 * A code's name exists once in a store, so asking twice never makes two.
 * Whenever Shopify does not plainly say it is made, the store is read: the
 * very code he asked for counts as made (an answer that got lost, a second
 * press). `taken`: the store has another code by this name.
 */
export async function makeCode(
  store: ShopifyStore,
  wanted: NewCode,
  now = Date.now()
): Promise<
  { state: 'made' } | { state: 'taken'; now: CodeNow } | { state: 'refused' }
> {
  if (!store.change) throw new ShopifyError('missing_access')
  let lost: ShopifyError | null = null
  try {
    const said = made.safeParse(
      await store.change(makeCodeDocument, {
        basicCodeDiscount: {
          title: wanted.code,
          code: wanted.code,
          startsAt: new Date(now).toISOString(),
          endsAt: wanted.endsAt,
          context: { all: 'ALL' },
          customerGets: {
            value: { percentage: wanted.percent / 100 },
            items: { all: true }
          },
          appliesOncePerCustomer: true
        }
      })
    )
    if (!said.success) lost = new ShopifyError('invalid_response')
    else {
      const { codeDiscountNode, userErrors } = said.data.discountCodeBasicCreate
      if (codeDiscountNode && !userErrors.length) return { state: 'made' }
    }
  } catch (error) {
    if (
      !(error instanceof ShopifyError) ||
      !['unavailable', 'invalid_response'].includes(error.kind)
    )
      throw error
    lost = error
  }
  try {
    const there = (await readCodes(store, [wanted.code])).get(wanted.code)
    // The same percent on only some products is another code.
    if (
      isThis(there, wanted) &&
      forAll.safeParse(await store.ask(madeCodeDocument, { code: wanted.code }))
        .success
    )
      return { state: 'made' }
    if (there && there.state !== 'missing')
      return { state: 'taken', now: there }
  } catch (error) {
    // It may have been made: that is what he must read, not why the look failed.
    throw lost ?? error
  }
  if (lost) throw lost
  return { state: 'refused' }
}
