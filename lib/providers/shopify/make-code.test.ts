// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { isStoreChange, isStoreRead, makeCodeDocument } from './documents'
import { ShopifyError } from './errors'
import { ShopifyKeyStore } from './key-store'
import { makeCode } from './make-code'
import { readCodes } from './reads'
import { SampleShopifyStore } from './sample-store'
import { ShopifySignInStore } from './sign-in-store'

const key = {
  domain: 'cedar-lane.myshopify.com',
  clientId: 'a'.repeat(32),
  clientSecret: 'shpss_not_a_real_secret_0000'
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status })
const token = () => json({ access_token: 'token-0000000000', scope: '' })
const done = (node: unknown, userErrors: unknown[] = []) =>
  json({
    data: { discountCodeBasicCreate: { codeDiscountNode: node, userErrors } }
  })
const made = () => done({ id: 'gid://shopify/DiscountCodeNode/7' })
const taken = () =>
  done(null, [{ field: ['basicCodeDiscount', 'code'], code: 'TAKEN' }])
const has = (percentage: number, endsAt: string | null) =>
  json({
    data: {
      c0: {
        codeDiscount: {
          __typename: 'DiscountCodeBasic',
          status: 'ACTIVE',
          endsAt,
          customerGets: { value: { percentage } }
        }
      }
    }
  })
const scope = (items = 'AllDiscountItems') =>
  json({
    data: {
      codeDiscountNodeByCode: {
        codeDiscount: {
          appliesOncePerCustomer: true,
          usageLimit: null,
          minimumRequirement: null,
          context: { __typename: 'DiscountBuyerSelectionAll' },
          customerGets: { items: { __typename: items } }
        }
      }
    }
  })
const none = () => json({ data: { c0: null } })
/** A store that gives these answers after its token. */
function store(...list: (Response | Error)[]) {
  const sent: { query: string; variables: Record<string, unknown> }[] = []
  let first = true
  const fetcher = vi.fn(async (_url: unknown, init?: RequestInit) => {
    if (first) {
      first = false
      return token()
    }
    sent.push(JSON.parse(String(init!.body)))
    const next = list.shift()
    if (!next) throw new Error('not expected')
    if (next instanceof Error) throw next
    return next
  }) as unknown as typeof fetch
  return { store: new ShopifyKeyStore(key, { fetcher }), sent }
}
const spring = {
  code: 'SPRING15',
  percent: 15,
  endsAt: '2027-01-31T23:59:59.000Z'
}
const changes = (sent: { query: string }[]) =>
  sent.filter(({ query }) => query === makeCodeDocument).length

describe('making a discount code (OFFER-CODES-001)', () => {
  it('is the only change that can be sent, and never as a read', async () => {
    expect(isStoreChange(makeCodeDocument)).toBe(true)
    expect(isStoreRead(makeCodeDocument)).toBe(false)
    expect(makeCodeDocument.match(/discount\w+\(/g)).toEqual([
      'discountCodeBasicCreate('
    ])
    const { store: shop, sent } = store()
    for (const other of [
      'mutation { discountCodeDelete(id: "1") { deletedCodeDiscountId } }',
      `${makeCodeDocument} `
    ]) {
      await expect(shop.change(other, {})).rejects.toThrow('fixed store change')
      await expect(shop.ask(other)).rejects.toThrow('fixed store reads')
    }
    expect(sent).toHaveLength(0)
    expect(
      'change' in new ShopifySignInStore('https://mcp.shopify.com/mcp', 't')
    ).toBe(false)
  })
  it('makes a percent off everything, for everyone, once each', async () => {
    const { store: shop, sent } = store(made())
    expect(
      await makeCode(shop, spring, Date.parse('2026-12-30T12:00:00Z'))
    ).toEqual({ state: 'made' })
    expect(sent).toEqual([
      {
        query: makeCodeDocument,
        variables: {
          basicCodeDiscount: {
            title: 'SPRING15',
            code: 'SPRING15',
            startsAt: '2026-12-30T12:00:00.000Z',
            endsAt: spring.endsAt,
            context: { all: 'ALL' },
            customerGets: {
              value: { percentage: 0.15 },
              items: { all: true }
            },
            appliesOncePerCustomer: true
          }
        }
      }
    ])
  })
  it('looks in the store when the answer got lost, and never asks twice', async () => {
    const there = store(
      new Error('timeout'),
      has(0.15, '2027-01-31T23:59:59Z'),
      scope()
    )
    expect(await makeCode(there.store, spring)).toEqual({ state: 'made' })
    expect(changes(there.sent)).toBe(1)
    const not = store(json({}, 502), none())
    await expect(makeCode(not.store, spring)).rejects.toMatchObject({
      kind: 'unavailable'
    })
    expect(changes(not.sent)).toBe(1)
    // Looking failed too: still the lost answer, it may have been made.
    const blind = store(new Error('timeout'), json({}, 429))
    await expect(makeCode(blind.store, spring)).rejects.toMatchObject({
      kind: 'unavailable'
    })
  })
  it('counts the very same code as made, another by that name as taken', async () => {
    expect(
      await makeCode(
        store(taken(), has(0.15, '2027-01-31T23:59:59Z'), scope()).store,
        spring
      )
    ).toEqual({ state: 'made' })
    // The same percent, but only on some products.
    expect(
      await makeCode(
        store(
          taken(),
          has(0.15, '2027-01-31T23:59:59Z'),
          scope('DiscountCollections')
        ).store,
        spring
      )
    ).toMatchObject({ state: 'taken' })
    for (const other of [has(0.1, '2027-01-31T23:59:59Z'), has(0.15, null)])
      expect(await makeCode(store(taken(), other).store, spring)).toMatchObject(
        { state: 'taken' }
      )
    expect(
      await makeCode(
        store(done(null, [{ code: 'INVALID' }]), none()).store,
        spring
      )
    ).toEqual({ state: 'refused' })
  })
  it('says when the app may not make codes', async () => {
    const { store: shop, sent } = store(
      json({ errors: [{ extensions: { code: 'ACCESS_DENIED' } }] })
    )
    await expect(makeCode(shop, spring)).rejects.toMatchObject({
      kind: 'missing_access'
    })
    expect(sent).toHaveLength(1)
    await expect(
      makeCode({ ask: async () => ({}) }, spring)
    ).rejects.toBeInstanceOf(ShopifyError)
  })
  it('works in the made-up store too', async () => {
    const code = { code: 'SAMPLE15', percent: 15, endsAt: null }
    expect(await makeCode(new SampleShopifyStore(), code)).toEqual({
      state: 'made'
    })
    // Kept for the next request, which opens the store anew.
    expect(
      (await readCodes(new SampleShopifyStore(), ['SAMPLE15'])).get('SAMPLE15')
    ).toMatchObject({ state: 'active', percent: 15 })
    expect(
      await makeCode(new SampleShopifyStore(), {
        ...code,
        code: 'welcome10'
      })
    ).toMatchObject({ state: 'taken', now: { percent: 10 } })
  })
})
