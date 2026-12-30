import { describe, expect, it } from 'vitest'
import { cartParts, fillCartBlock, scanCart } from './cart-block'
import { emailAt, flowKinds, flowStepOf, needsOrders, recipes } from './recipes'
import { campaignDirectionIssues } from '@/features/client-design/campaign-direction'
import {
  brandProducts,
  checkFlowStep,
  flowStepBrief,
  flowStepDirection,
  leavesPricesOut
} from './step'
import { originalCards, planFor } from './template-library'

const lead = {
  id: '00000000-0000-4000-8000-000000000301',
  title: 'Bench mat',
  url: 'https://store.example/products/bench-mat',
  price: '$48.00'
}
const picture = 'https://app.example/api/client-design/assets/a1'
const step = {
  flow: '00000000-0000-4000-8000-000000000901',
  kind: 'cart' as const,
  position: 1,
  of: 2,
  waitHours: 1
}
const email = `<table><tr><td>
<a data-gros-cart="link" href="https://store.example/products/bench-mat?utm_source=klaviyo&amp;utm_medium=email&amp;utm_campaign=cart"><img data-gros-cart="image" src="${picture}" alt="Bench mat on a bench" width="300"></a>
<p>You left <span data-gros-cart="name">Bench mat</span> behind.</p>
<p data-gros-cart="price">$48.00</p>
<a data-gros-cart="link" href="https://store.example/products/bench-mat?utm_source=klaviyo&amp;utm_medium=email&amp;utm_campaign=cart">Back to your cart</a>
</td></tr></table>`
const unpriced = (html: string) =>
  html.replace('<p data-gros-cart="price">$48.00</p>', '')
const draft = (html = email, subject = 'Still thinking it over?') => ({
  html,
  subject,
  preview_text: 'Your cart is saved and ready when you are'
})
const check = (d = draft(), s = step) =>
  checkFlowStep(d, { step: s, lead, leadImages: [picture] }).map(
    (issue) => issue.message
  )

describe('an email of an admin’s template (FLOW-TEMPLATES-001)', () => {
  it('is briefed from the messages the flow was built with', () => {
    const plan = planFor(originalCards.get('cart')!)
    plan[0] = { ...plan[0]!, title: 'Mine', goal: 'My goal.', angle: 'My way.' }
    const own = flowStepOf({ journeyFlow: { ...step, plan } })!
    expect(flowStepDirection(own, [lead])).toMatchObject({
      goal: 'My goal.',
      angle: 'My way.'
    })
    expect(flowStepDirection(step, [lead])).not.toMatchObject({
      goal: 'My goal.'
    })
    expect(flowStepBrief(own, lead)).not.toHaveProperty('sent_note')
    // Another time than the recipe's: `sent` wins from the reader's words,
    // also for a message the recipe does not have.
    plan[0] = { ...plan[0]!, waitHours: 5 }
    const later = { ...own, waitHours: 5, plan }
    const note = /own times.*sent is right/
    expect(flowStepBrief(later, lead).sent_note).toMatch(note)
    const three = [...plan, { ...plan[1]!, waitHours: 90 }]
    expect(
      flowStepBrief(
        { ...own, plan: three, position: 3, of: 3, waitHours: 90 },
        lead
      ).sent_note
    ).toMatch(note)
    // The owner's own change is still told as theirs.
    expect(flowStepBrief({ ...later, waitHours: 7 }, lead).sent_note).toMatch(
      /owner chose this time/
    )
    // What is true for the reader stays with what started the flow.
    expect(flowStepBrief(own, lead).reader).toEqual(
      flowStepBrief(step, lead).reader
    )
    // A plan that cannot be read never stops the job.
    expect(flowStepOf({ journeyFlow: { ...step, plan: ['?'] } })).toMatchObject(
      { plan: null }
    )
  })
})

describe('a flow email’s place in its flow', () => {
  it('is read from the saved row, and only when it is whole', () => {
    expect(flowStepOf({ journeyFlow: step })).toEqual(step)
    expect(flowStepOf({ referenceEngine: 'client_claude' })).toBeNull()
    expect(flowStepOf({ journeyFlow: { ...step, kind: 'other' } })).toBeNull()
  })

  it('tells Claude when it is sent, and never offers a discount', () => {
    const brief = flowStepBrief(step, lead)
    expect(brief.sent).toBe(
      '1 hour after someone adds to cart, unless they start checkout or place an order first'
    )
    expect(
      flowStepBrief({ ...step, position: 2, waitHours: 24 }, lead)
    ).toMatchObject({
      sent: '1 day after someone adds to cart, unless they start checkout or place an order first',
      cart_block: { required: true }
    })
    expect(brief.cart_block).toMatchObject({
      required: true,
      stand_in_product: { title: 'Bench mat' }
    })
    expect(flowStepDirection(step, [lead])).toMatchObject({
      source: 'journey_flow',
      lead_product_id: lead.id,
      offer: { kind: 'none' }
    })
  })
})

describe('the other flows about the reader’s own product (FLOW-108)', () => {
  const at = (kind: 'checkout' | 'browse' | 'order', position = 1) => ({
    ...step,
    kind,
    position,
    waitHours: recipes[kind].steps[position - 1]!.waitHours
  })

  it('tell Claude what this reader did and where the links lead', () => {
    expect(flowStepBrief(at('checkout'), lead)).toMatchObject({
      flow: 'Left checkout',
      sent: '1 hour after someone starts checkout, unless they place an order first',
      reader: {
        did: expect.stringContaining('left before paying'),
        links_to: expect.stringContaining('their own checkout')
      }
    })
    expect(flowStepBrief(at('browse', 2), lead)).toMatchObject({
      flow: 'Browsed and left',
      sent: '2 days after someone views a product, unless they add to cart, start checkout or place an order first',
      // They never added it: "your cart" would not be true.
      reader: { avoid: expect.stringContaining('in their cart') }
    })
    expect(recipes.browse.reader.say.join()).not.toContain('cart')
  })

  it('stop when the reader goes on, and do not start for one who is further', () => {
    const { cart, checkout, browse } = recipes
    expect(browse.recentStops.signals).toEqual(['cart', 'checkout'])
    expect(cart.recentStops.signals).toEqual(['checkout'])
    expect(checkout.recentStops.signals).toEqual([])
    const last = (kind: keyof typeof recipes) =>
      recipes[kind].steps.at(-1)!.waitHours
    for (const kind of flowKinds) {
      const { stops, recentStops, starts, reentryDays, steps } = recipes[kind]
      expect(recentStops.signals).not.toContain(starts)
      // FLOW-111: only a flow that waits, and that every order starts again,
      // may stop on the event that starts it.
      if (stops.includes(starts!)) {
        expect(reentryDays).toBe(0)
        expect(steps[0]!.waitHours).toBeGreaterThan(0)
      }
      // Welcome looks a few days back instead: people join while ordering.
      // What an order takes nobody out of: what comes after one, and news
      // about the reader's own box or sold-out product.
      const sells = !['order', 'shipped', 'backInStock'].includes(starts ?? '')
      if (sells && !/^(?:sub|delivered)/.test(starts ?? ''))
        expect(
          kind === 'welcome'
            ? recentStops.signals.includes('order')
            : needsOrders(kind)
        ).toBe(true)
      // Long enough for this flow's own last email and the other flow's.
      for (const other of flowKinds.filter(
        (k) =>
          k === kind ||
          // An order takes people out of Welcome for the days they join
          // while ordering, not for all of Thank you.
          (k !== 'order' && recentStops.signals.some((s) => s === k))
      ))
        if (recentStops.signals.length)
          expect(recentStops.days * 24).toBeGreaterThan(last(other))
      const waits = recipes[kind].steps.map((s) => s.waitHours)
      expect(waits).toEqual([...new Set(waits)].sort((a, b) => a - b))
    }
  })

  it('need the marked product too, in their own words', () => {
    for (const [kind, words] of [
      ['checkout', 'left at checkout'],
      ['browse', 'looked at'],
      ['order', 'ordered']
    ] as const) {
      const mine = {
        html: unpriced(email.replace('Back to your cart', 'See it again')),
        subject: 'Still thinking it over?',
        preview_text: 'One tap and you are there'
      }
      const issues = (d: typeof mine = mine) =>
        checkFlowStep(d, { step: at(kind), lead, leadImages: [picture] })
      expect(issues()).toEqual([])
      expect(issues({ ...mine, html: '<p>Hello</p>' })[0]!.message).toContain(
        `Show the product the reader ${words}`
      )
      expect(
        issues({ ...mine, subject: 'Your Bench mat is waiting' })[0]!.allowed
      ).toContain(recipes[kind].reader.say[0])
    }
  })
})

describe('an email without a price (FLOW-110)', () => {
  const html = email.replace('Back to your cart', 'See it again')
  const issues = (
    kind: 'checkout' | 'order',
    given = unpriced(html),
    subject = 'Thank you for your order'
  ) =>
    checkFlowStep(draft(given, subject), {
      step: { ...step, kind, waitHours: recipes[kind].steps[0]!.waitHours },
      lead,
      leadImages: [picture]
    })
  it('is asked for and checked where the price would be wrong or is paid', () => {
    for (const kind of ['checkout', 'order'] as const) {
      expect(leavesPricesOut({ ...step, kind })).toBe(true)
      const block = flowStepBrief({ ...step, kind }, lead).cart_block
      expect(block?.fields).toEqual(['image', 'name', 'link'])
      expect(block?.stand_in_product.price).toBeNull()
      expect(issues(kind, html)[0]!.message).toContain('Leave the price out')
    }
    expect(leavesPricesOut(step)).toBe(false)
    expect(flowStepBrief(step, lead).cart_block?.fields).toContain('price')
  })
  it('never says an order is on its way or has arrived', () => {
    for (const subject of [
      'Your order is on its way',
      'It’s on its way',
      'Your bench has arrived',
      'Your order has already shipped',
      'Your order’s on its way',
      'It’s arrived',
      'Your order just shipped',
      'Your order was delivered',
      'We’ve just shipped your order',
      'Thanks for your first order'
    ])
      expect(issues('order', undefined, subject)[0]!.message).toContain(
        'GROS does not know'
      )
    for (const subject of [
      'Once it has arrived, wipe it dry',
      'When your order has arrived',
      'Once your has arrived, wipe it dry',
      'As soon as it has arrived',
      'If something has arrived damaged, tell us',
      'Once your order is on its way',
      'If this is your first order, hello',
      'For when it arrives',
      'Has your order arrived?',
      'Tell us whether it has arrived',
      'Thank you for your order'
    ])
      expect(issues('order', undefined, subject)).toEqual([])
  })
  it('reads each block of the email on its own', () => {
    const body = (more: string) =>
      issues('order', unpriced(email).replace('<table>', `${more}<table>`))
    const tips = '<h1>Tips for when it arrives</h1>'
    expect(body(`${tips}<p>Wipe it dry.</p>`)).toEqual([])
    expect(body(`${tips}<p>Your order has shipped</p>`)).toHaveLength(1)
    // One sentence over two lines, or with a word in bold.
    expect(body('<p>Your order<br>has shipped</p>')).toHaveLength(1)
    expect(body('<p>Once it <b>has arrived</b></p>')).toEqual([])
  })
})

describe('a browse email', () => {
  const issues = (subject: string) =>
    checkFlowStep(draft(email, subject), {
      step: { ...step, kind: 'browse', waitHours: 2 },
      lead,
      leadImages: [picture]
    })
  it('never says the product is in the cart of someone who only looked', () => {
    for (const subject of [
      'Your cart is waiting',
      'Still in your bag',
      'You left this in your cart',
      'We saved it for you, back to your cart'
    ])
      expect(issues(subject)[0]!.message).toContain('they only looked at it')
    for (const subject of ['Add it to your cart', 'Take a second look'])
      expect(
        issues(subject).filter((i) => i.message.includes('the subject'))
      ).toEqual([])
    // The same words are true in the cart flow.
    expect(check(draft(email, 'Your cart is waiting'))).toEqual([])
  })
})

describe('the copy of a flow email', () => {
  const direction = flowStepDirection(step, [lead])
  const copy = (text: string) => ({
    lead_product_id: lead.id,
    angle: 'Answer the doubts',
    subject: 'Still thinking it over?',
    preview_text: 'Your cart is saved',
    blocks: [{ id: 'hero', text }]
  })
  const issues = (text: string, shipping: 'never' | { over: number } | null) =>
    campaignDirectionIssues(
      direction,
      copy(text),
      direction.objective,
      null,
      shipping
    ).map((issue) => issue.message)

  it('may state the store’s own shipping terms, which answer a doubt', () => {
    const line = 'Free shipping on orders over $50.'
    expect(issues(line, { over: 50 })).toEqual([])
    // Facts need no approval in a flow (FLOW-OFFER-001).
    expect(issues(line, null)).toEqual([])
  })

  it('carries no discount', () => {
    expect(issues('Take 10% off your cart today', { over: 50 })).toEqual([
      'Keep this campaign free of promotional offers as directed by GROS.'
    ])
  })
})

describe('the checks only a flow email needs', () => {
  it('passes a marked product', () => {
    expect(check()).toEqual([])
  })

  it('asks for the reader’s product in every email of the flow', () => {
    const bare = draft('<p>Your cart is waiting.</p>')
    expect(check(bare)).toEqual([
      expect.stringContaining('Show the product the reader left')
    ])
    expect(check(bare, { ...step, position: 2, waitHours: 24 })).toEqual([
      expect.stringContaining('Show the product the reader left')
    ])
  })

  it('never lets the stand-in through unmarked', () => {
    // The ordinary checks ask for the product's picture and link, so the
    // easiest wrong email shows the stand-in with no marks at all.
    expect(
      check(
        draft(
          `<a href="${lead.url}?utm_source=klaviyo"><img src="${picture}" alt="What you chose"></a>`
        ),
        { ...step, position: 2, waitHours: 24 }
      )
    ).toEqual([expect.stringContaining('Show the product the reader left')])
    const extra = (html: string) =>
      check(draft(email.replace('</td>', `${html}</td>`)))
    expect(extra(`<img src="${picture}" alt="Another view">`)).toEqual([
      expect.stringContaining('only in the marked picture')
    ])
    expect(extra(`<a href="${lead.url}">Shop now</a>`)).toEqual([
      expect.stringContaining('Mark every link to the stand-in product’s page')
    ])
    expect(extra('<p>Only $48.00</p>')).toEqual([
      expect.stringContaining('Mark the stand-in product’s price')
    ])
  })

  it('never lets the stand-in be named where GROS cannot swap it', () => {
    expect(check(draft(email, 'Your Bench Mat is waiting'))).toEqual([
      expect.stringContaining('Do not name the stand-in product in the subject')
    ])
    expect(
      check(
        draft(
          email.replace('behind.', 'behind. The bench&nbsp;mat ships fast.')
        )
      )
    ).toEqual([expect.stringContaining('in the email')])
    expect(
      check(
        draft(
          email.replace(
            '</td>',
            '<img src="https://app.example/api/client-design/assets/b2" alt="Bench mat again"></td>'
          )
        )
      )
    ).toEqual([expect.stringContaining('in an image description')])
  })

  it('reads names as a reader does: whole words, entities read', () => {
    const tee = { ...lead, title: 'Tee' }
    const named = (title: string, html: string, brand?: string) =>
      checkFlowStep(
        draft(
          email
            .replace('>Bench mat</span>', `>${html}</span>`)
            .replace('behind.', 'behind. Our guarantee: easy returns.')
        ),
        { step, lead: { ...lead, title }, leadImages: [picture], brand }
      ).map((issue) => issue.message)
    expect(named(tee.title, 'Tee')).toEqual([])
    expect(
      named('Women’s Tee – Black', 'Women&rsquo;s Tee &ndash; Black')
    ).toEqual([])
    expect(named('Bench mat', 'Bench mat<!-- product -->')).toEqual([])
    // A product named like its brand cannot be told from the brand.
    const lumen = (brand?: string) =>
      checkFlowStep(
        draft(
          email
            .replace('>Bench mat</span>', '>Lumen</span>')
            .replace('behind.', 'behind. The Lumen team')
        ),
        {
          step,
          lead: { ...lead, title: 'Lumen' },
          leadImages: [picture],
          brand
        }
      )
    expect(lumen('Lumen')).toEqual([])
    expect(lumen('Another brand')).toHaveLength(1)
  })

  it('rejects a marker on the wrong thing', () => {
    const wrong = email
      .replace(
        '<span data-gros-cart="name">Bench mat</span>',
        '<span data-gros-cart="name">Our <b>mat</b></span>'
      )
      .replace(`src="${picture}"`, 'src="https://elsewhere.example/x.jpg"')
      .replace('<p data-gros-cart="price">', '<p data-gros-cart="cost">')
      .replace(
        'bench-mat?utm_source=klaviyo&amp;utm_medium=email&amp;utm_campaign=cart">Back',
        'other?utm_source=klaviyo">Back'
      )
    expect(check(draft(wrong))).toEqual([
      expect.stringContaining('Use only these data-gros-cart values'),
      'The marked picture must be a registered image of the stand-in product.',
      expect.stringContaining('A marked name holds only'),
      expect.stringContaining('Mark the stand-in product’s price'),
      expect.stringContaining('A marked link is an <a>')
    ])
    expect(
      check(
        draft(
          email.replace(
            '<p data-gros-cart="price">$48.00</p>',
            '<table><tr><td>Total</td><td data-gros-cart="price">$48.00</td></tr></table>'
          )
        )
      )
    ).toEqual([expect.stringContaining('not on a table cell')])
  })

  it('keeps dates and deadlines out, and ordinary words in', () => {
    expect(check(draft(email, 'Ends tonight: your cart'))).toEqual([
      expect.stringContaining('Remove the date or deadline from the subject')
    ])
    const body = (text: string) =>
      check(draft(email.replace('behind.', `behind. ${text}`)))
    expect(body('Order by Dec 12.')).toEqual([
      expect.stringContaining('from the email')
    ])
    expect(body('Back in stock 3rd of March.')).toHaveLength(1)
    expect(body('New for 2027.')).toHaveLength(1)
    for (const fine of [
      '&copy; 2026 Store Inc.',
      'Sydney NSW 2000',
      'Loved in 2000+ homes',
      'Decide 30 days later',
      'We marked 5 favourites',
      'Returns within 30 days'
    ])
      expect(body(fine), fine).toEqual([])
  })
})

describe('filling the reader’s product', () => {
  it('finds the marked parts', () => {
    expect(cartParts(email).map((p) => [p.field, p.tag, p.text])).toEqual([
      ['link', 'a', ''],
      ['image', 'img', ''],
      ['name', 'span', 'Bench mat'],
      ['price', 'p', '$48.00'],
      ['link', 'a', 'Back to your cart']
    ])
    const scan = scanCart(
      `${email}<style>p{color:red}</style><img src="https://x.example/l.png" alt="Logo">`
    )
    expect(scan.text).toBe('You left behind. Back to your cart')
    expect(scan.alts).toEqual(['Logo'])
    expect(scan.images.map((i) => i.field)).toEqual(['image', null])
  })

  it('has a plain version for a cart without product details', () => {
    const plain = fillCartBlock(email, {
      name: 'your <item>',
      link: 'https://store.example/cart?a=1&b="2"'
    })
    expect(plain).toContain(
      '<p>You left <span data-gros-cart="name">your &lt;item&gt;</span> behind.</p>'
    )
    // The picture goes with the link that held nothing else.
    expect(plain).not.toMatch(/<img|\$48|bench-mat/)
    expect(plain.match(/<a /g)).toHaveLength(1)
    expect(plain).toContain(
      'href="https://store.example/cart?a=1&amp;b=&quot;2&quot;">Back to your cart'
    )
    // Nothing else moved.
    expect(plain.startsWith('<table><tr><td>\n\n<p>You left')).toBe(true)
    expect(plain.endsWith('</a>\n</td></tr></table>')).toBe(true)
  })

  it('keeps a link that holds more than the picture', () => {
    const html = `<a data-gros-cart="link" href="https://store.example/products/bench-mat"><img data-gros-cart="image" src="${picture}" alt=""> See it</a>`
    expect(fillCartBlock(html, { name: 'x', link: 'https://s.example' })).toBe(
      '<a data-gros-cart="link" href="https://s.example"> See it</a>'
    )
  })

  it('keeps the email’s own links when the store’s site is not known', () => {
    const plain = fillCartBlock(email, { name: 'your item', link: null })
    expect(plain).toContain('bench-mat?utm_source=klaviyo')
    expect(plain).toContain('>your item</span>')
    expect(plain).not.toMatch(/<img|\$48/)
  })

  it('leaves an email without marks alone', () => {
    expect(
      fillCartBlock('<p>Hello</p>', { name: 'x', link: 'https://a.example' })
    ).toBe('<p>Hello</p>')
  })
})

describe('Welcome, which knows no product of the reader (FLOW-109)', () => {
  const hello = (position = 1) => ({
    ...step,
    kind: 'welcome' as const,
    position,
    of: 3,
    waitHours: recipes.welcome.steps[position - 1]!.waitHours
  })
  const plainEmail = `<table><tr><td><p>Good to have you here.</p><img src="${picture}" alt="Bench mat on a bench"><p>Bench mat</p><a href="${lead.url}">See the Bench mat</a><a href="https://store.example">Visit the store</a></td></tr></table>`
  const issues = (html = plainEmail, subject = 'Welcome to the store') =>
    checkFlowStep(
      { html, subject, preview_text: 'What we make and why' },
      { step: hello(), lead, leadImages: [picture] }
    ).map((issue) => issue.message)

  it('tells Claude there is no product to swap', () => {
    expect(flowStepBrief(hello(), lead)).toMatchObject({
      flow: 'Welcome',
      sent: 'Right away after someone joins your list, unless they place an order first',
      cart_block: null,
      offer: 'none',
      reader: { avoid: expect.stringContaining('welcome gift') }
    })
    expect([1, 2, 3].map((n) => brandProducts(hello(n)))).toEqual([1, 1, 3])
    expect(brandProducts(step)).toBeNull()
  })

  it('may name and show the store’s products as themselves', () => {
    expect(issues()).toEqual([])
    expect(issues('<p>Good to have you here.</p>')).toEqual([])
    expect(issues(plainEmail, 'Meet the Bench mat')).toEqual([])
  })

  it('keeps the products it may show with the claim, and asks for one only where it needs one', () => {
    const more = { id: '00000000-0000-4000-8000-000000000302' }
    expect(flowStepDirection(hello(3), [lead, more])).toMatchObject({
      lead_product_id: lead.id,
      product_ids: [lead.id, more.id]
    })
    expect(flowStepDirection(step, [lead])).not.toHaveProperty('product_ids')
    expect(
      [1, 3].map((n) => flowStepBrief(hello(n), lead).show_products)
    ).toEqual(['optional', 'at least one'])
    expect(flowStepBrief(step, lead).show_products).toBeNull()
  })

  it('refuses a mark, because nothing would be swapped', () => {
    expect(issues(email)).toEqual([
      expect.stringContaining('Remove every data-gros-cart mark')
    ])
  })

  it('never promises a code GROS does not know about', () => {
    for (const subject of [
      'Your welcome code is inside',
      'A welcome gift for you',
      'Ready for your first order?'
    ])
      expect(issues(plainEmail, subject)).toHaveLength(1)
  })
  it('leaves ordinary words about gifts and a product’s own name alone', () => {
    for (const subject of [
      'Pick your gift and we wrap it',
      'A welcome gift for new parents'
    ])
      expect(issues(plainEmail, subject)).toEqual([])
    const named = {
      html: '<p>Meet the Welcome Offer Box</p>',
      subject: 'Meet the Welcome Offer Box',
      preview_text: 'What we make and why'
    }
    const context = { step: hello(), lead, leadImages: [] }
    expect(checkFlowStep(named, context)).not.toEqual([])
    expect(
      checkFlowStep(named, { ...context, products: ['Welcome Offer Box'] })
    ).toEqual([])
  })
})

describe('customers who stayed away (FLOW-111)', () => {
  const away = (kind: 'winback' | 'lasttry', position = 1) => ({
    ...step,
    kind,
    position,
    of: 2,
    waitHours: recipes[kind].steps[position - 1]!.waitHours
  })
  const issues = (subject: string, html = '<p>Good to see you again.</p>') =>
    checkFlowStep(
      { html, subject, preview_text: 'Have a look around' },
      { step: away('lasttry'), lead, leadImages: [picture] }
    ).map((issue) => issue.message)

  it('tells Claude when it is sent, and that GROS knows no product', () => {
    expect(flowStepBrief(away('winback'), lead)).toMatchObject({
      flow: 'Win back',
      sent: '90 days after someone places an order, unless they order again first',
      cart_block: null,
      show_products: 'at least one',
      offer: 'none'
    })
    expect(flowStepBrief(away('lasttry'), lead)).toMatchObject({
      flow: 'Last try',
      sent: '180 days after someone places an order, unless they order again first',
      show_products: 'at least one'
    })
    expect([1, 2].map((n) => brandProducts(away('lasttry', n)))).toEqual([3, 3])
  })

  it('keeps a wait of half a year with the email, and no longer than 210 days', () => {
    const saved = (waitHours: number) =>
      flowStepOf({ journeyFlow: { ...away('lasttry', 2), waitHours } })
    expect(saved(194 * 24)?.waitHours).toBe(4656)
    expect(saved(5040)).not.toBeNull()
    expect(saved(5041)).toBeNull()
  })

  it('promises no code, and never says goodbye: the store keeps writing', () => {
    for (const subject of [
      'Your gift is waiting',
      'Here is your gift',
      'Your promo code',
      'A discount for you',
      'Our last email to you',
      'This will be our last email',
      'This is the last message from us',
      'Goodbye for now',
      'We’re taking you off our list',
      'You’ll be removed from our list',
      'We’ll no longer email you',
      'You will not hear from us again',
      'Your code is inside',
      'Use code BACK10',
      'This is our last email',
      'One last email from us',
      'We’ll stop emailing you',
      'We will remove you from our list',
      'Thanks again for your first order'
    ])
      expect(issues(subject)[0]).toContain('This is not true for this reader')
    for (const subject of [
      'It has been a while',
      'Since your last order',
      'Good to see you again',
      'One last thing worth knowing',
      'The last notebook you need',
      'This is the last message bag you need',
      'Here’s your gift guide',
      'Open your gift list',
      'We’ll take you from sofa to summit',
      'We will stop sending plastic',
      'Say goodbye to dry skin',
      'Not sure what your first order should be?',
      'Made to last'
    ])
      expect(issues(subject)).toEqual([])
  })
})

describe('the flows for every other place (FLOW-114)', () => {
  it('never tell Claude to say what the check refuses', () => {
    for (const kind of flowKinds) {
      const { reader, steps, startWords } = recipes[kind]
      const words = [...reader.say, ...steps.map((s) => s.title), startWords]
      for (const said of words)
        expect(reader.untrue?.test(said) ?? false, `${kind}: ${said}`).toBe(
          false
        )
    }
  })

  it.each([
    ['shipped', 'Your package has arrived'],
    ['shipped', 'It arrives on Friday'],
    ['shipped', 'Track your order here'],
    ['shipped', 'Track it here'],
    ['shipped', 'Your order is here'],
    ['shipped', 'It arrives in 3–5 business days'],
    ['shipped', 'Shipping takes 3 to 5 days'],
    ['shipped', 'It should be with you in two to three days'],
    ['checkin', 'Your order was delivered'],
    ['checkin', 'Get a discount for your review'],
    ['checkin', 'Leave us a 5-star review'],
    ['visit', 'We noticed you looking around'],
    ['visit', 'Your cart is waiting'],
    ['visit', 'Thanks for your visit'],
    ['visit', 'You were just here'],
    ['restock', 'Only 3 left'],
    ['restock', 'We saved one for you'],
    ['restock', 'We kept one for you'],
    ['restock', 'Get it before it sells out again'],
    ['restock', 'It is selling out fast'],
    ['restock', 'While supplies last'],
    ['firstproduct', 'Ready for your first order'],
    ['again', 'You’re running low'],
    ['second', 'It is on its way'],
    ['best', 'Thank you for your third order'],
    ['best', 'You are now a VIP'],
    ['best', 'You are part of our VIP club'],
    ['best', 'You have ordered 5 times'],
    ['substart', 'Your box ships on Monday'],
    ['substart', 'Your box ships every 30 days'],
    ['subupcoming', 'Your next box ships in 3 days'],
    ['subskipped', 'Your subscription was cancelled'],
    ['subskipped', 'Your subscription is paused'],
    ['subskipped', 'You skipped a box'],
    ['subfailed', 'Your card has expired'],
    ['subfailed', 'Your payment was declined'],
    ['subfailed', 'We will try again tomorrow'],
    ['subfailed', 'Your subscription will be cancelled'],
    ['subcancelled', 'This is goodbye'],
    ['subcancelled', 'You won’t hear from us again'],
    ['subcancelled', 'Please don’t go'],
    ['subcancelled', 'Use code COMEBACK']
  ] as const)('%s does not say “%s”', (kind, said) => {
    expect(recipes[kind].reader.untrue!.test(said)).toBe(true)
  })

  it.each([
    ['shipped', 'Your order is on its way'],
    ['shipped', 'Once it has arrived, give it a good shake'],
    ['delivered', 'Now that your order is here, a good start'],
    ['shipped', 'Enjoy free shipping this week'],
    ['checkin', 'Has it arrived? Tell us how you like it'],
    ['checkin', 'Your order should have arrived by now'],
    ['restock', 'It is back, and one tap away'],
    ['again', 'Time to restock? Have a look'],
    ['second', 'Thank you for coming back'],
    ['second', 'We have shipped thousands of orders'],
    ['subfailed', 'If your card has expired, put in a new one'],
    ['subskipped', 'A break is fine, take your time'],
    ['subupcoming', 'Your next box is coming up soon'],
    ['subfailed', 'A payment for your subscription did not go through'],
    ['subcancelled', 'You are welcome any time']
  ] as const)('%s may say “%s”', (kind, said) => {
    expect(recipes[kind].reader.untrue!.test(said)).toBe(false)
  })

  it('say when a sold-out product is back, not when it was asked for', () => {
    expect(
      flowStepBrief(
        { ...step, kind: 'restock', position: 1, of: 1, waitHours: 0 },
        lead
      ).sent
    ).toBe(
      'When the product is back in stock, after someone asks for a sold-out product'
    )
    expect(emailAt('restock', 0)).toBe('Back in stock')
    expect(emailAt('shipped', 0)).toBe('Now')
  })
})
