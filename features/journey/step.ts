import type { Store } from '@/features/email-build/ports'
import type { CampaignDirection } from '@/features/client-design/campaign-direction'
import type { DesignIssue } from '@/features/client-design/contracts'
import { cartFields, cartMarker, scanCart } from './cart-block'
import type { FlowChange } from './changes'
import { packOf } from './packs'
import {
  addedBrief,
  messagesOf,
  recipeStep,
  recipes,
  sendsWhen,
  timeChanged,
  type FlowStep
} from './recipes'
import { lasting, minutesOf } from './times'

/**
 * FLOW-102: what the client's Claude is told about an email that belongs to
 * a flow, and the checks only such an email needs. Everything else (lease,
 * assets, copy review, links, prices, the reference comparison) is the
 * ordinary design job.
 */
type CatalogProduct = Store['products'][number]

export const flowStepPromptKey = 'client-claude-flow-email'
export const flowStepPromptVersion = '2026-12-29.1'

export const flowStepInstructions = `This job is one email of an automated flow, not a dated campaign. Read flow_step in get_job first: it says which flow, which email, when it is sent and what it is for. It takes priority over anything in the main playbook that assumes a send date or a campaign offer. A flow keeps sending for months, so write copy that stays true: no dates, seasons, deadlines, "today only", stock counts or launch language. Use no discount, code or promotional offer in this flow.
flow_step.reader says what the reader did, where the links lead, which words are true for every reader and what to avoid: write for that reader, and give the main button words that fit where it leads.
When flow_step.cart_block is null, GROS knows no product of this reader and the email is about the brand. Every reader gets it exactly as you design it, so put no data-gros-cart mark anywhere. The main button leads to the storefront URL, or to products[0] when the email shows it. Show only products from products in get_job, each with its own picture, name and link, and only where they help: an email about the brand can do without one, unless flow_step.show_products says at least one. lead_product_id in review_copy is products[0] also when the email does not show it. Leave out every price and amount, because they change while the email keeps sending. Do not write as if you know what the reader likes, looked at or bought.
When flow_step.cart_block is set, the email is about one product of the reader's, and GROS does not know which until the email is sent. Design with flow_step.cart_block.stand_in_product as the stand-in and mark the parts that change for each reader. Put data-gros-cart="image" on the one <img> of that product, data-gros-cart="name" on each element whose only content is the product name written exactly as stand_in_product.title, data-gros-cart="price" on each element whose only content is its price, and data-gros-cart="link" on every <a> that leads to the product, including the main button. Marked name and price elements hold plain words only, with no inner tags. Mark a price on its own <span> or <p>, never on a table cell, and put no label such as "Price" or "Total" beside it, because the price is left out when the store sends none. When flow_step.cart_block.fields does not list price, mark no price and leave every price and amount out of the email. Show the stand-in only inside the marked parts: no second picture of it, no unmarked link to its page and no unmarked price. GROS swaps these parts for the reader's own product, and falls back to a version without picture or price when the store sends no product details, so the sentence around a marked name must still read well when the name becomes "your item". Never write the stand-in product's name, price or description anywhere else: not in the subject, preview text, headline, body or alt text of another image. Use words such as those in flow_step.reader.say instead. Every marked link leads to the stand-in product's page in your design, also when flow_step.reader.links_to names another place: GROS swaps it.
When flow_step.design_pack is set, it is the look the store owner chose for every email of this flow, and it wins over the reference. Follow flow_step.design_pack.guide for the ground, the alignment, the headline, the place, size and corners of the picture, the button, and how much and how warmly the email speaks. Keep the reference's order of sections and spacing where the guide says nothing. In the whole-email review, compare against the reference as the guide changes it: a difference the guide asks for is intended, so name it and take no points off for it, and take points off where the email does not follow the guide. Keep every email of the flow in this one look. Colours always come from the brand's own palette, with strong contrast between text and ground. Fonts, logo and photos are the brand's own too, unless the guide names a headline font for a brand without one. Without a design_pack, take the look from the reference.
When flow_step.changes.asked is not empty, the owner asked for these changes to the saved email, in their own words. Call get_saved_design first and start from the design it returns: draft, or owner_sees when that is set, which is the newer email the owner is looking at, with the GROS footer already in its HTML (leave that footer out of yours). Make the changes and leave everything else as it is: the same layout, words, pictures and asset IDs. Both lists run from the oldest request to the newest, and the newest wins where two disagree. flow_step.changes.earlier lists requests from before, for context: do not undo one that is in the design unless a newer request asks for it. What the owner names wins over the reference and the design pack, so a difference they asked for is intended: name it in the whole-email review and take no points off for it. A request never allows an unapproved fact or claim, a discount in this flow, a date or a deadline, and it cannot change when the email is sent. With a cart_block it never allows an unmarked stand-in product or an email without the one marked product picture, name and link either. If one asks for that, do the rest and tell the owner in your message what you left out and why.
When flow_step.other_messages is set, do not repeat the idea of anything in it. When flow_step has an owner_wish, also one that is null, the owner added this email to the flow by hand. owner_wish says in their own words what it is about: make the whole email about that. When owner_wish is null, they left the idea to you: choose one true thing about this store that helps this reader. The email can go out later than the rest of the flow expected, so go by flow_step.sent and write nothing that may no longer hold by then. owner_wish never allows an unapproved fact or claim, a discount in this flow, a date or a deadline, and it cannot change when the email is sent. If it asks for that, do the rest and tell the owner in your message what you left out and why.
Use the reference for layout and rhythm as usual. Keep the email short: one idea, one main button. With a cart_block that button is a marked link and lead_product_id in review_copy is the stand-in product. Finish every job with submit_design.`

/** How long after the start a message goes out, in words. */
const wait = (step: FlowStep) => {
  const minutes = minutesOf(step)
  return minutes ? lasting(minutes) : 'Right away'
}
/** When it is sent, and what stops it before. */
export const sentWords = (step: FlowStep) => {
  const flow = recipes[step.kind]
  return [
    // The wait for the product comes first, and any other one after it.
    flow.restock && !minutesOf(step)
      ? `When the product is back in stock, after ${flow.startWords}`
      : `${wait(step)} after ${sendsWhen(step.kind)}`,
    ...(flow.stopWords ? [`unless ${flow.stopWords} first`] : [])
  ].join(', ')
}
/** Said beside `sent` when the owner chose the time (FLOW-118). */
export const newTime = (step: FlowStep) =>
  timeChanged(step)
    ? {
        sent_note:
          'The owner chose this time. Where another line here speaks of another time, sent is right.'
      }
    : {}

/** GROS's decisions for the copy: no offer, and the stand-in as lead. */
export function flowStepDirection(
  step: FlowStep,
  products: Pick<CatalogProduct, 'id'>[]
): CampaignDirection {
  const recipe = recipeStep(step)
  return {
    source: 'journey_flow',
    objective: 'product_discovery',
    goal: recipe?.goal ?? 'Bring the reader back to the store.',
    angle: recipe?.angle ?? 'Give the reader one clear reason to come back.',
    lead_product_id: products[0]!.id,
    // Kept with the claim, as the lead is: the bestsellers change.
    ...(brandProducts(step) === null
      ? {}
      : { product_ids: products.map(({ id }) => id) }),
    offer: { kind: 'none', reason: 'This flow sends without a discount.' }
  }
}

/**
 * FLOW-109: how many of the store's products this email may show. Null for
 * a flow about the reader's own product, which has one stand-in.
 */
export const brandProducts = (step: FlowStep) =>
  recipes[step.kind].reader.product === null
    ? // What the owner asked for can need more than one (FLOW-120).
      step.added
      ? 3
      : (recipeStep(step)?.products ?? 1)
    : null

/** A price the email could show would be wrong, or is no longer of use. */
export const leavesPricesOut = (step: FlowStep) =>
  brandProducts(step) !== null || !!recipes[step.kind].reader.noPrice

/** What the checks ask of the products a flow email may show. */
export const productsToShow = (step: FlowStep) =>
  brandProducts(step) === null
    ? undefined
    : recipeStep(step)?.products
      ? 'some'
      : 'none'

/** Undone requests no longer count: the owner asked for something, or not. */
export const changedByOwner = (changes: FlowChange[]) =>
  changes.some((change) => change.state !== 'undone')

/**
 * Whether the design must keep the reference's large picture near the top:
 * not in a flow whose pack uses small ones only, and not when the owner
 * asked for changes, which may be about that picture.
 */
export const keepsLeadArtwork = (
  step: FlowStep | null,
  reference: { leadArtwork: boolean } | null,
  changes: FlowChange[] = []
) =>
  !!reference?.leadArtwork &&
  !packOf(step?.pack)?.smallPictures &&
  !changedByOwner(changes)

/** What get_job says about the flow, in the connector's own field style. */
export function flowStepBrief(
  step: FlowStep,
  lead: Pick<CatalogProduct, 'id' | 'title' | 'url' | 'price'>,
  changes: FlowChange[] = []
) {
  const said = (state: FlowChange['state']) =>
    changes.filter((c) => c.state === state).map((c) => c.words)
  const flow = recipes[step.kind]
  const recipe = recipeStep(step)
  const pack = packOf(step.pack)
  // The emails alone: a text between two of them is not one (FLOW-115).
  const emails = messagesOf(step.kind, step.texts).flatMap((m, i) =>
    m.channel === 'email' && !step.removed?.includes(i + 1) ? [i + 1] : []
  )
  return {
    flow: flow.name,
    email:
      step.own?.nth ?? (emails.indexOf(step.position) + 1 || step.position),
    of: step.own?.of ?? (step.texts ? emails.length : step.of),
    starts_when: flow.startWords,
    sent: sentWords(step),
    ...newTime(step),
    ...addedBrief(step),
    purpose: recipe?.title ?? null,
    goal: recipe?.goal ?? null,
    reader: {
      did: flow.reader.did,
      links_to: flow.reader.link,
      say: flow.reader.say,
      avoid: flow.reader.avoid
    },
    evergreen: true,
    offer: 'none',
    design_pack: pack ? { name: pack.name, guide: pack.guide } : null,
    changes: { asked: said('open'), earlier: said('done') },
    show_products:
      productsToShow(step) === 'some'
        ? 'at least one'
        : productsToShow(step) === 'none'
          ? 'optional'
          : null,
    cart_block:
      flow.reader.product === null
        ? null
        : {
            required: true,
            marker: cartMarker,
            fields: flow.reader.noPrice
              ? cartFields.filter((field) => field !== 'price')
              : cartFields,
            stand_in_product: {
              id: lead.id,
              title: lead.title,
              url: lead.url,
              price: flow.reader.noPrice ? null : lead.price
            },
            fallback_name: fallbackName
          }
  }
}

export const fallbackName = 'your item'

const destination = (raw: string) => {
  try {
    const url = new URL(raw.replaceAll('&amp;', '&'))
    return `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`
  } catch {
    return null
  }
}
export const plain = (text: string) =>
  text.normalize('NFKC').replace(/\s+/g, ' ').trim().toLowerCase()
export const literal = (text: string) =>
  text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** A phrase as whole words: "Tee" is not in "guarantee". */
export const says = (text: string, phrase: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}])${literal(plain(phrase))}(?![\\p{L}\\p{N}])`,
    'u'
  ).test(plain(text))

/** Dates and deadlines: an email that is sent for months cannot carry them. */
const month =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)'
export const dated = new RegExp(
  `\\b(?:${month}\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?(?![\\d%])\\b(?!\\s+(?:days?|hours?|weeks?|months?|years?)\\b)|\\d{1,2}(?:st|nd|rd|th)?\\s+(?:of\\s+)?${month}\\b|(?:spring|summer|fall|autumn|winter|new for|in|by|until|through)\\s+20\\d\\d\\b(?!\\+|,\\d)|(?:today|tonight|this (?:week|weekend|month)) only\\b|(?:ends?|expires?|until|before)\\s+(?:today|tonight|tomorrow|midnight|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\\b|black friday|cyber monday|christmas|valentine|mother'?s day|father'?s day)`,
  'i'
)
/** Tags that lay out a table: a price is never marked on one of them. */
const tableTags = ['table', 'thead', 'tbody', 'tfoot', 'tr', 'td', 'th']

export type FlowStepDraft = {
  html: string
  subject: string
  preview_text: string
}

export function checkFlowStep(
  draft: FlowStepDraft,
  context: {
    step: FlowStep
    lead: Pick<CatalogProduct, 'id' | 'title' | 'url' | 'price'>
    /** Registered images of the stand-in product, by their hosted URL. */
    leadImages: string[]
    /** A product named like its brand cannot be told from the brand. */
    brand?: string | null
    /** The titles of the store's products this email may show as they are. */
    products?: string[]
  }
): DesignIssue[] {
  const issues: DesignIssue[] = []
  const add = (message: string, found?: string, allowed?: string) => {
    if (!issues.some((issue) => issue.message === message))
      issues.push({ check: 'flow', message, found, allowed })
  }
  const { lead } = context
  const { reader } = recipes[context.step.kind]
  const scan = scanCart(draft.html)
  const { parts } = scan
  const of = (field: string) => parts.filter((p) => p.field === field)
  const unknown = parts.find(
    (p) => !(cartFields as readonly string[]).includes(p.field)
  )
  if (unknown && reader.product !== null)
    add(
      `Use only these ${cartMarker} values: ${cartFields.join(', ')}.`,
      `${cartMarker}="${unknown.field}"`
    )
  const home = destination(lead.url)
  const own = reader.product !== null
  if (!own) {
    if (parts.length)
      add(
        `Remove every ${cartMarker} mark. This flow knows no product of the reader’s, so nothing is swapped.`,
        `${cartMarker}="${parts[0]!.field}"`
      )
  } else if (!parts.length)
    add(
      `Show the product the reader ${reader.product} and mark it: ${cartMarker}="image" on its picture, "name" on its name and "link" on every link to it.`
    )
  else {
    const images = of('image')
    if (images.length !== 1)
      add(`Mark exactly one picture with ${cartMarker}="image".`)
    for (const image of images)
      if (
        image.tag !== 'img' ||
        !context.leadImages.includes(image.attrs.src?.value ?? '')
      )
        add(
          'The marked picture must be a registered image of the stand-in product.',
          image.attrs.src?.value ?? `<${image.tag}>`
        )
    // Whatever shows the stand-in outside a marked part reaches every
    // reader as it is, whichever product is theirs.
    const loose = scan.images.find(
      (image) =>
        image.field !== 'image' && context.leadImages.includes(image.src)
    )
    if (loose)
      add(
        'Show the stand-in product only in the marked picture. GROS cannot swap a second picture of it.',
        loose.src
      )
    const names = of('name')
    if (!names.length) add(`Mark the product name with ${cartMarker}="name".`)
    for (const name of names)
      if (!name.textOnly || plain(name.text) !== plain(lead.title))
        add(
          'A marked name holds only the stand-in product’s exact title, with no inner tags.',
          name.text || `<${name.tag}>`,
          lead.title
        )
    for (const price of of('price'))
      if (reader.noPrice)
        add(
          `Leave the price out. ${reader.noPrice}`,
          price.text || `<${price.tag}>`
        )
      else if (!price.textOnly || !price.text)
        add(
          'A marked price holds only the price, with no inner tags.',
          price.text || `<${price.tag}>`
        )
      else if (tableTags.includes(price.tag))
        add(
          'Mark the price on its own <span> or <p>, not on a table cell.',
          `<${price.tag}>`
        )
    if (lead.price && plain(scan.text).includes(plain(lead.price)))
      add(
        reader.noPrice
          ? `Leave the price out. ${reader.noPrice}`
          : `Mark the stand-in product’s price with ${cartMarker}="price", or leave the price out.`,
        lead.price
      )
    const links = of('link')
    if (!links.length)
      add(`Mark every link to the product with ${cartMarker}="link".`)
    for (const link of links)
      if (
        link.tag !== 'a' ||
        !home ||
        destination(link.attrs.href?.value ?? '') !== home
      )
        add(
          'A marked link is an <a> that leads to the stand-in product’s page.',
          link.attrs.href?.value ?? `<${link.tag}>`,
          lead.url
        )
    const stray = scan.links.find(
      (link) => link.field !== 'link' && home && destination(link.href) === home
    )
    if (stray)
      add(
        `Mark every link to the stand-in product’s page with ${cartMarker}="link".`,
        stray.href
      )
  }
  // It can be any product of the store, so the stand-in is never named
  // outside the parts GROS swaps.
  const places = [
    ['the subject', draft.subject],
    ['the preview text', draft.preview_text],
    ['the email', scan.text],
    ['an image description', scan.alts.join(' · ')]
  ] as const
  if (
    own &&
    plain(lead.title).length > 2 &&
    !(context.brand && says(context.brand, lead.title))
  )
    for (const [where, text] of places)
      if (says(text, lead.title))
        add(
          `Do not name the stand-in product in ${where}. The reader’s product can be a different one.`,
          lead.title,
          `“${fallbackName}”, “${reader.say[0]}” or a marked ${cartMarker}="name" element`
        )
  for (const [where, text] of places) {
    // A product may be called "Welcome gift box": its name is no promise.
    const said = (context.products ?? []).reduce(
      (left, title) => left.replaceAll(title, ' '),
      // Line by line: "when it arrives" in a heading says nothing about the
      // sentence below it.
      where === 'the email' ? scan.lines : text
    )
    const found = reader.untrue ? said.match(reader.untrue)?.[0] : null
    if (found)
      add(
        `This is not true for this reader in ${where}. ${reader.avoid}`,
        found,
        reader.say.join(', ')
      )
  }
  for (const [where, text] of places.slice(0, 3)) {
    const found = text.match(dated)?.[0]
    if (found)
      add(
        `Remove the date or deadline from ${where}. A flow email is sent for months.`,
        found
      )
  }
  return issues
}
