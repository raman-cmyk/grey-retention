import { z } from 'zod'
import type { SignalKey, SlotKey } from './map'
import { packKeys } from './packs'

/**
 * FLOW-102: the flows GROS can build, as plain data. A recipe says when the
 * flow starts and stops and what each email is for; the client's own Claude
 * designs each email as its own job (docs/FLOW_LEFT_A_CART_PLAN.md).
 * FLOW-108: most of them show the reader's own product, taken from the event
 * that starts the flow (cart-block.ts, cart-fields.ts). FLOW-109: one that
 * starts from a list knows no product, so its emails are about the brand.
 * FLOW-110: one that starts with an order shows what the reader bought.
 * FLOW-111: Win back and Last try start with an order too, and write only
 * when no other order came: about the brand, months later.
 */
/** A wait GROS may use, in hours: 210 days. */
export const longestWait = 5040
export const flowKinds = [
  'cart',
  'checkout',
  'browse',
  'welcome',
  'order',
  'winback',
  'lasttry'
] as const
export type FlowKind = (typeof flowKinds)[number]

type Step = {
  /** Hours after the event that starts the flow. */
  waitHours: number
  title: string
  goal: string
  angle: string
  /** Words for the email library: the kind of email whose look fits. */
  look: { role: string[] }
  /** How many of the store's products it may show; one when not said. */
  products?: number
}

/** For a customer who stayed away: what GROS cannot promise or know. */
const awayAvoid =
  'Never mention a code, a discount or a gift. Never name or guess what they bought, or say this was their first order. Never say this is the last email or that they will be taken off the list: the store keeps writing. Never call a product new or back in stock unless an approved fact says so.'
const awayUntrue = new RegExp(
  [
    // A question about it says nothing: "Not sure about your first order?"
    'your first (?:order|purchase)\\b(?![^.!?\\n]*\\?)',
    // A code or a gift GROS does not know of; a gift guide is fine.
    'your (?:(?:exclusive|special|welcome back|comeback|promo|discount|coupon) )*(?:code|discount|coupon)\\b',
    '(?:a|an) (?:(?:exclusive|special|little|promo|discount|coupon) )*(?:code|discount|coupon) (?:for you|inside)\\b',
    'use (?:the |this |my )?code\\b',
    'welcome back (?:offer|code|discount|gift)\\b',
    "(?:claim|open|unwrap|here(?:[’']s| is)) your (?:free )?gift\\b(?! (?:guide|list|card|box|set|wrap|bag|idea|finder)s?\\b)",
    'your (?:free )?gift (?:is|awaits|inside)\\b',
    // A goodbye: the store keeps writing.
    "(?:(?:this|it) (?:is|will be)|(?:it|here|this)[’']s|this[’']ll be) the (?:very )?(?:last|final) (?:e-?mail|message|note)\\b(?! (?:bag|book|board|card|pad)s?\\b)",
    '(?:our|my|one) (?:very )?(?:last|final) (?:e-?mail|message)\\b(?! (?:bag|book|board|card|pad)s?\\b)',
    'good-?bye\\b(?! to\\b)',
    '(?:remove|removing|take|taking|drop|dropping) (?:you|your (?:name|address|e-?mail)) (?:from|off) (?:our|the|this|my) (?:(?:e-?mail|mailing) )?(?:list|e-?mails)\\b',
    '(?:be|being|been|get) (?:removed|taken|dropped) (?:from|off) (?:our|the|this|my) (?:(?:e-?mail|mailing) )?(?:list|e-?mails)\\b',
    'stop (?:e-?mailing|writing to|sending) you\\b',
    'stop sending e-?mails\\b',
    "(?:we|i)(?: will|[’']ll) (?:stop (?:e-?mailing|writing)|(?:no longer|not|never) (?:e-?mail|write to) you)\\b",
    'no longer hear from us\\b',
    "(?:won[’']t|will not|will never) (?:e-?mail|write to|hear from) (?:you|us) (?:again|any ?more)\\b"
  ]
    .map((words) => `\\b(?:${words})`)
    .join('|'),
  'i'
)

export const recipes: Record<
  FlowKind,
  {
    slot: SlotKey
    name: string
    /** The store's event that starts it; null: joining the list the owner picks. */
    starts: SignalKey | null
    startWords: string
    /** What takes a person out once they do it after coming in. */
    stops: SignalKey[]
    /** More events that take a person out, which no place on the journey has. */
    stopEvents?: { names: RegExp; missing: string }[]
    /**
     * Stops that also count when they came shortly before: the person is in
     * the next flow along then, and nobody gets both. An order is not one of
     * them, but most orders come with a checkout, so someone who just bought
     * is left alone for these days too. Only Welcome counts an order itself,
     * because people also join the list while they order. The days reach past
     * this flow's last email.
     */
    recentStops: { signals: SignalKey[]; days: number }
    stopWords: string
    /**
     * Every start counts, also right after the one before. Only for a flow
     * that stops on the event that starts it: a second order takes the
     * reader out, so it has to begin the wait again. Not set: after 30 days.
     */
    everyTime?: true
    /**
     * Not for people with a running subscription: their next box can be three
     * months or more away, and they never left (FLOW-113).
     */
    noSubscribers?: true
    /** Library email types whose layout suits this flow, best first. */
    emailTypes: string[]
    /** What Claude is told about the reader of this flow's emails. */
    reader: {
      /** "the product the reader ..."; null: the flow knows no product. */
      product: string | null
      did: string
      /** Where the marked links lead once the email is sent. */
      link: string
      /** Words for the product that are true for every reader. */
      say: string[]
      avoid: string | null
      /** What is never true for this reader, as GROS can check it. */
      untrue: RegExp | null
      /** Why no price or amount may be in the email; not set: it may. */
      noPrice?: string
    }
    steps: Step[]
  }
> = {
  cart: {
    slot: 'cart',
    name: 'Left a cart',
    starts: 'cart',
    startWords: 'someone adds to cart',
    stops: ['order'],
    recentStops: { signals: ['checkout'], days: 2 },
    stopWords: 'they start checkout or place an order',
    emailTypes: ['abandoned_cart', 'abandoned_checkout', 'browse_abandonment'],
    reader: {
      product: 'left in their cart',
      did: 'They added a product to their cart and left before checkout.',
      link: 'the page of the product they left',
      say: ['your cart', 'your pick', 'what you chose'],
      avoid: null,
      untrue: null
    },
    steps: [
      {
        waitHours: 1,
        title: 'Their product and a link back',
        goal: 'Bring the reader back to the product they left in their cart.',
        angle:
          'Show the product the reader chose and make it one tap to return to it. Keep it short, warm and useful. No pressure and no discount.',
        look: { role: ['first_touch', 'single', 'reminder'] }
      },
      {
        waitHours: 24,
        title: 'Common doubts',
        goal: 'Answer the doubts that stop people from ordering.',
        angle:
          'Answer the questions that hold a shopper back, such as fit, shipping and returns, using only facts approved for this brand. Then show their product again and offer the way back to it.',
        look: { role: ['follow_up', 'final_touch', 'reminder'] }
      }
    ]
  },
  checkout: {
    slot: 'checkout',
    name: 'Left checkout',
    starts: 'checkout',
    startWords: 'someone starts checkout',
    stops: ['order'],
    recentStops: { signals: [], days: 2 },
    stopWords: 'they place an order',
    emailTypes: ['abandoned_checkout', 'abandoned_cart', 'browse_abandonment'],
    reader: {
      product: 'left at checkout',
      did: 'They started checkout and left before paying. Their checkout can hold more than one product, and the email shows the first one.',
      link: 'their own checkout, with everything they picked, or the store when it sends no checkout link',
      say: ['your checkout', 'what you picked', 'your order'],
      avoid:
        'Never say the product shown is the only one, how many products there are, or that anything was ordered or paid.',
      untrue: null,
      // The event has a number in the shopper's own currency, and the sign
      // beside it would be the store's.
      noPrice: 'The reader’s checkout can be in another currency.'
    },
    steps: [
      {
        waitHours: 1,
        title: 'Their order and a link back',
        goal: 'Bring the reader back to finish the checkout they started.',
        angle:
          'Remind the reader that their order is not finished and make it one tap to go on. Keep it short, warm and useful. No pressure and no discount.',
        look: { role: ['first_touch', 'single', 'reminder'] }
      },
      {
        waitHours: 24,
        title: 'Questions before paying',
        goal: 'Answer the questions that stop people at the last step.',
        angle:
          'Answer what holds a shopper back right before paying, such as shipping, returns and how to get help, using only facts approved for this brand. Then offer the way back to finish the order.',
        look: { role: ['follow_up', 'final_touch', 'reminder'] }
      }
    ]
  },
  browse: {
    slot: 'viewed',
    name: 'Browsed and left',
    starts: 'viewed',
    startWords: 'someone views a product',
    stops: ['order'],
    recentStops: { signals: ['cart', 'checkout'], days: 3 },
    stopWords: 'they add to cart, start checkout or place an order',
    emailTypes: ['browse_abandonment', 'abandoned_cart', 'abandoned_checkout'],
    reader: {
      product: 'looked at',
      did: 'They looked at a product and left without adding it to their cart.',
      link: 'the page of the product they looked at',
      say: ['what you looked at', 'your find', 'the one you viewed'],
      avoid:
        'Never say the product is in their cart, saved or reserved: they only looked at it.',
      // "Add it to your cart" is fine; "your cart is waiting" is not.
      untrue:
        /\b(?:your (?:shopping )?(?:cart|bag|basket)(?:['’]s| is| are| was| has| misses| awaits)|(?:in|inside|from|back to|return to|left in) your (?:shopping )?(?:cart|bag|basket)|(?:saved|reserved|held) for you)\b/i
    },
    steps: [
      {
        waitHours: 2,
        title: 'The product they looked at',
        goal: 'Help the reader find the product they looked at again.',
        angle:
          'Show the product the reader looked at and make it one tap to see it again. Light and helpful: they only looked, so do not push and offer no discount.',
        look: { role: ['first_touch', 'single', 'reminder'] }
      },
      {
        waitHours: 48,
        title: 'Why people choose this store',
        goal: 'Give the reader a good reason to take a second look.',
        angle:
          'Say what makes this brand worth choosing, using only facts and customer words approved for this brand. Then show the product they looked at again and offer the way back to it.',
        look: { role: ['follow_up', 'final_touch', 'reminder'] }
      }
    ]
  },
  welcome: {
    slot: 'welcome',
    name: 'Welcome',
    starts: null,
    startWords: 'someone joins your list',
    // Not since the flow started but in these days: someone who joins while
    // ordering is a customer already, and their order came first.
    stops: [],
    recentStops: { signals: ['order'], days: 5 },
    stopWords: 'they place an order',
    emailTypes: ['welcome', 'story', 'education', 'social_proof'],
    reader: {
      product: null,
      did: 'They joined the store’s email list. GROS does not know what they looked at or whether they ordered long ago.',
      link: 'the store',
      say: ['welcome', 'good to have you here', 'glad you joined'],
      avoid:
        'Never mention a code, a discount or a welcome gift: GROS does not know what the sign-up promised. Never say this would be their first order.',
      untrue:
        /\b(?:your first (?:order|purchase)|your (?:(?:welcome|exclusive|special|new customer) )?(?:code|discount|coupon)|use code|welcome (?:offer|code|discount)|your welcome gift|welcome gift (?:is |for you|from us|inside|waiting)|(?:claim|open|unwrap|here[’']s) your gift|your gift is (?:inside|here|waiting|ready))/i
    },
    steps: [
      {
        waitHours: 0,
        title: 'Hello, and what this store is about',
        goal: 'Greet the reader and make clear what this store is and who it is for.',
        angle:
          'Say hello, then say in one plain idea what this brand makes and why it exists, using only facts approved for this brand. Offer one way into the store. Warm and short, no discount.',
        look: { role: ['first_touch', 'single'] }
      },
      {
        waitHours: 48,
        title: 'The story behind the brand',
        goal: 'Give the reader a reason to trust and remember this brand.',
        angle:
          'Tell one true part of the brand’s story, such as who makes it, how or why, using only facts approved for this brand. If the approved facts hold no story, show how the product is made or chosen instead. Do not invent people, places or numbers.',
        look: { role: ['follow_up', 'single'] }
      },
      {
        waitHours: 96,
        title: 'What to try first',
        goal: 'Help the reader choose where to start.',
        angle:
          'Show the few products given for this email and say plainly who or what each one is for, using approved facts and customer words. Make choosing easy and leave prices out.',
        look: { role: ['final_touch', 'follow_up', 'single'] },
        products: 3
      }
    ]
  },
  order: {
    slot: 'order',
    name: 'Thank you',
    starts: 'order',
    startWords: 'someone places an order',
    stops: [],
    stopEvents: [
      {
        names: /^(?:cancell?ed order|order cancell?ed)$/i,
        missing:
          'Your store sends no cancelled orders to Klaviyo, so people who cancel get these emails too.'
      },
      {
        names: /^(?:refunded order|order refunded)$/i,
        missing:
          'Your store sends no refunds to Klaviyo, so people who get their money back get these emails too.'
      }
    ],
    recentStops: { signals: [], days: 1 },
    stopWords: 'they cancel the order or get a refund',
    emailTypes: ['post_purchase', 'education', 'review_request', 'story'],
    reader: {
      product: 'ordered',
      did: 'They placed an order. It can hold more than one product, and the email shows the first one. GROS does not know when it ships or arrives.',
      link: 'the page of the product they ordered when the store sends that link, or the store',
      say: ['your order', 'what you ordered', 'when it arrives'],
      avoid:
        'Never say the order has shipped, is on its way or has arrived, or how long it takes: GROS does not know. Never say the product shown is the only one they ordered or that this is their first order. Leave out prices, order numbers and anything that looks like a receipt: the store sends its own.',
      // "Once it has arrived" is fine; "it has arrived" is not.
      untrue:
        /(?<!\b(?:once|when|whenever|whether|if|until|after|before|as soon as)\b[^.!?,;:\n]{0,60})\b(?:(?:has|have) (?:already |just |now )?(?:been )?(?:shipped|delivered|arrived)|(?:was|were) (?:already |just )?(?:shipped|delivered)|(?:order|package|parcel|it)(?:[’']s)? (?:already |just |now )?(?:shipped|arrived)|(?:is|are|\w+[’'](?:s|re)) (?:already |now |just )?on (?:its|the|their) way|(?:we|we[’']ve|we have) (?:already |just |now )?(?:shipped|sent|delivered) (?:your|the) (?:order|package|parcel)|your first (?:order|purchase))\b(?![^.!?\n]*\?)/i,
      noPrice: 'The reader has paid for this already.'
    },
    steps: [
      {
        waitHours: 0,
        title: 'Thank you for the order',
        goal: 'Thank the reader and make them glad they chose this store.',
        angle:
          'Say thank you in the brand’s own voice, show what they ordered and give one true reason it was a good choice, using only facts approved for this brand. Short and warm. It sells nothing and does not repeat the store’s order confirmation.',
        look: { role: ['first_touch', 'single'] }
      },
      {
        waitHours: 96,
        title: 'How to get the most from it',
        goal: 'Help the reader use and look after what they ordered.',
        angle:
          'Give a few simple tips for using, storing or looking after what this brand sells. Use only approved facts that are true for every product of the store, because the product can be any of them. When there are too few, say what the brand stands for and how to get help. The order may not have arrived yet, so write for when it does. Do not sell.',
        look: { role: ['follow_up', 'single'] }
      },
      {
        waitHours: 336,
        title: 'How is it going',
        goal: 'Find out whether the reader is happy and keep the door open.',
        angle:
          'Ask how they like what they ordered and say plainly how to get help if something is not right, using only approved facts. Then offer one easy way back to the store. No discount, no pressure and no promise of a reward for answering.',
        look: { role: ['final_touch', 'follow_up', 'single'] }
      }
    ]
  },
  winback: {
    slot: 'winBack',
    name: 'Win back',
    starts: 'order',
    startWords: 'someone places an order',
    stops: ['order'],
    recentStops: { signals: [], days: 1 },
    stopWords: 'they order again',
    everyTime: true,
    noSubscribers: true,
    emailTypes: ['winback', 'story', 'social_proof', 'education'],
    reader: {
      product: null,
      did: 'They ordered from this store about three months ago and have not ordered since. GROS does not know here what they bought or how many times they ordered before.',
      link: 'the store',
      say: ['good to see you again', 'since your last order', 'welcome back'],
      avoid: awayAvoid,
      untrue: awayUntrue
    },
    steps: [
      {
        waitHours: 90 * 24,
        title: 'Good to see you again',
        goal: 'Bring back a customer who has not ordered for a while.',
        angle:
          'Say in one warm line that it has been a while. Then show the few products given for this email and say plainly who or what each one is for, using approved facts and customer words. Make it easy to look around again. No discount, no pressure and no guilt.',
        look: { role: ['first_touch', 'single'] },
        products: 3
      },
      {
        waitHours: 97 * 24,
        title: 'Why people come back',
        goal: 'Remind the reader why they chose this store.',
        angle:
          'Say what makes this brand worth coming back to, using only facts and customer words approved for this brand. One reason, told well, and one way back to the store. Do not repeat the email before it and offer no discount.',
        look: { role: ['final_touch', 'follow_up', 'single'] }
      }
    ]
  },
  lasttry: {
    slot: 'lost',
    name: 'Last try',
    starts: 'order',
    startWords: 'someone places an order',
    stops: ['order'],
    recentStops: { signals: [], days: 1 },
    stopWords: 'they order again',
    everyTime: true,
    noSubscribers: true,
    emailTypes: ['winback', 'story', 'social_proof', 'education'],
    reader: {
      product: null,
      did: 'They ordered from this store about six months ago and have not ordered since. GROS does not know here what they bought, how many times they ordered before or why they stayed away.',
      link: 'the store',
      say: ['it has been a while', 'since your last order', 'welcome back'],
      avoid: awayAvoid,
      untrue: awayUntrue
    },
    steps: [
      {
        waitHours: 180 * 24,
        title: 'It has been a while',
        goal: 'Open the door again for a customer who stayed away for months.',
        angle:
          'Short and personal, like a note from the store. Say it has been a while, say plainly how to get help if something was not right, using only approved facts, and offer one way back. Do not ask for an answer the store cannot handle, and do not blame the reader.',
        look: { role: ['first_touch', 'single'] }
      },
      {
        waitHours: 194 * 24,
        title: 'One good reason to come back',
        goal: 'Give the reader one strong reason to look again.',
        angle:
          'Show the few products given for this email with the strongest approved fact or customer words for each. Make choosing easy and leave prices out. No discount, no deadline and no goodbye.',
        look: { role: ['final_touch', 'follow_up', 'single'] },
        products: 3
      }
    ]
  }
}

/** What an email's saved row says about the flow it belongs to. */
export const flowStepSchema = z.object({
  flow: z.uuid(),
  kind: z.enum(flowKinds),
  position: z.int().min(1).max(6),
  of: z.int().min(1).max(6),
  waitHours: z.int().min(0).max(longestWait),
  /** The look the flow was built with (FLOW-105); none for older flows. */
  pack: z.enum(packKeys).nullish().catch(null)
})
export type FlowStep = z.infer<typeof flowStepSchema>

export function flowStepOf(checkpoint: unknown): FlowStep | null {
  const read = z.object({ journeyFlow: flowStepSchema }).safeParse(checkpoint)
  return read.success ? read.data.journeyFlow : null
}

export const recipeStep = (step: FlowStep) =>
  recipes[step.kind].steps[step.position - 1] ?? null

export type Look = {
  id: string
  emailType: string
  role: string
  quality: number
}

/**
 * The library design each email is laid out from: the right kind of email
 * first, then the place in a sequence, then the better design. Two emails
 * of one flow get different designs when the library has enough.
 */
export function pickLooks(kind: FlowKind, looks: Look[]): string[] | null {
  if (!looks.length) return null
  const recipe = recipes[kind]
  const rank = (list: readonly string[], value: string) => {
    const at = list.indexOf(value)
    return at < 0 ? list.length : at
  }
  const used = new Set<string>()
  return recipe.steps.map((step) => {
    const order = [...looks].sort(
      (a, b) =>
        Number(used.has(a.id)) - Number(used.has(b.id)) ||
        rank(recipe.emailTypes, a.emailType) -
          rank(recipe.emailTypes, b.emailType) ||
        rank(step.look.role, a.role) - rank(step.look.role, b.role) ||
        b.quality - a.quality ||
        a.id.localeCompare(b.id)
    )
    const best = order[0]!
    used.add(best.id)
    return best.id
  })
}
