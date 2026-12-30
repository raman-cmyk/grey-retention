import { z } from 'zod'
import { orderRanges, type SignalKey, type SlotKey } from './map'
import { packKeys } from './packs'
import { moreRecipes } from './recipes-more'
import { anyOf, codes, firstOrder, gifts, goodbyes } from './untrue'
import { atWords, lasting } from './words'

/**
 * FLOW-102: the flows GROS can build, as plain data. A recipe says when the
 * flow starts and stops and what each email is for; the client's own Claude
 * designs each email as its own job (docs/FLOW_LEFT_A_CART_PLAN.md).
 * FLOW-108: most of them show the reader's own product, taken from the event
 * that starts the flow (cart-block.ts, cart-fields.ts). FLOW-109: one that
 * starts from a list knows no product, so its emails are about the brand.
 * FLOW-110: one that starts with an order shows what the reader bought.
 * FLOW-111: Win back and Last try start with an order too, and write only
 * when no other order came: about the brand, months later. FLOW-114: every
 * other place on the journey (recipes-more.ts). FLOW-115: seven of them can
 * have texts beside their emails (`textPlans`).
 */
/** A wait GROS may use, in hours: 210 days. */
export const longestWait = 5040
/** Klaviyo and the page both take six messages in one flow. */
export const mostMessages = 6
export const flowKinds = [
  'cart',
  'checkout',
  'browse',
  'welcome',
  'order',
  'winback',
  'lasttry',
  'visit',
  'restock',
  'firstproduct',
  'shipped',
  'delivered',
  'checkin',
  'again',
  'second',
  'best',
  'substart',
  'subcheckin',
  'subupcoming',
  'subskipped',
  'subfailed',
  'subcancelled'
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
  /**
   * FLOW-OFFER-001: this email carries the store's own discount code when
   * GROS has one that fits (flow-offer.ts), and this angle with it.
   */
  offer?: { pick: 'lowest' | 'highest'; angle: string }
}

/** For a customer who stayed away: what GROS cannot promise or know. */
const awayRules =
  'Never name or guess what they bought, or say this was their first order. Never say this is the last email or that they will be taken off the list: the store keeps writing. Never call a product new or back in stock unless the store says so.'
const awayReader = {
  avoid: `Never mention a code, a discount or a gift. ${awayRules}`,
  untrue: anyOf(firstOrder, codes, goodbyes),
  withOffer: {
    avoid: `Offer only the discount code in campaign_direction: no gift, no other discount and no end date. ${awayRules}`,
    untrue: anyOf(firstOrder, gifts, goodbyes)
  }
}

export type Recipe = {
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
  /** Null: nothing takes a person out. */
  stopWords: string | null
  /**
   * A person comes in again only after this many days; null: never. 0: every
   * start counts, also right after the one before, which a flow that stops on
   * the event that starts it needs: a second order takes the reader out, so
   * it has to begin the wait again. Not set: 30, or never from a list.
   */
  reentryDays?: number | null
  /** The first email waits until the product is back in stock. */
  restock?: true
  /**
   * Not for people with a running subscription: their next box can be three
   * months or more away, and they never left (FLOW-113). Nor for a flow
   * the subscription ones already do the job of (FLOW-114).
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
    /** The same two for an email that carries the store's discount code. */
    withOffer?: { avoid: string; untrue: RegExp }
    /** Why no price or amount may be in the email; not set: it may. */
    noPrice?: string
  }
  steps: Step[]
}

export const recipes: Record<FlowKind, Recipe> = {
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
          'Answer the questions that hold a shopper back, such as fit, shipping and returns, using what this store says about itself. Then show their product again and offer the way back to it.',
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
          'Answer what holds a shopper back right before paying, such as shipping, returns and how to get help, using what this store says about itself. Then offer the way back to finish the order.',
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
          'Say what makes this brand worth choosing, using what this store and its customers say. Then show the product they looked at again and offer the way back to it.',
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
          'Say hello, then say in one plain idea what this brand makes and why it exists, using what this store says about itself. Offer one way into the store. Warm and short, no discount.',
        look: { role: ['first_touch', 'single'] }
      },
      {
        waitHours: 48,
        title: 'The story behind the brand',
        goal: 'Give the reader a reason to trust and remember this brand.',
        angle:
          'Tell one true part of the brand’s story, such as who makes it, how or why, using what this store says about itself. If the store tells no story, show how the product is made or chosen instead. Do not invent people, places or numbers.',
        look: { role: ['follow_up', 'single'] }
      },
      {
        waitHours: 96,
        title: 'What to try first',
        goal: 'Help the reader choose where to start.',
        angle:
          'Show the few products given for this email and say plainly who or what each one is for, using the words of the store and its customers. Make choosing easy and leave prices out.',
        look: { role: ['final_touch', 'follow_up', 'single'] },
        products: 3
      }
    ]
  },
  order: {
    slot: 'order',
    name: 'Thank you',
    starts: 'order',
    // Second and later orders have their own flows (FLOW-114).
    startWords: 'someone places their first order',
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
    // Its count of one order ends it at the second (FLOW-114).
    stopWords: 'they order again, cancel the order or get a refund',
    // Subscription welcome and How is it going are their thank you.
    noSubscribers: true,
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
          'Say thank you in the brand’s own voice, show what they ordered and give one true reason it was a good choice, using what this store says about itself. Short and warm. It sells nothing and does not repeat the store’s order confirmation.',
        look: { role: ['first_touch', 'single'] }
      },
      {
        waitHours: 96,
        title: 'How to get the most from it',
        goal: 'Help the reader use and look after what they ordered.',
        angle:
          'Give a few simple tips for using, storing or looking after what this brand sells. Use only facts that are true for every product of the store, because the product can be any of them. When there are too few, say what the brand stands for and how to get help. The order may not have arrived yet, so write for when it does. Do not sell.',
        look: { role: ['follow_up', 'single'] }
      },
      {
        waitHours: 336,
        title: 'How is it going',
        goal: 'Find out whether the reader is happy and keep the door open.',
        angle:
          'Ask how they like what they ordered and say plainly how to get help if something is not right, using what this store says about itself. Then offer one easy way back to the store. No discount, no pressure and no promise of a reward for answering.',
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
    reentryDays: 0,
    noSubscribers: true,
    emailTypes: ['winback', 'story', 'social_proof', 'education'],
    reader: {
      product: null,
      did: 'They ordered from this store about three months ago and have not ordered since. GROS does not know here what they bought or how many times they ordered before.',
      link: 'the store',
      say: ['good to see you again', 'since your last order', 'welcome back'],
      ...awayReader
    },
    steps: [
      {
        waitHours: 90 * 24,
        title: 'Good to see you again',
        goal: 'Bring back a customer who has not ordered for a while.',
        angle:
          'Say in one warm line that it has been a while. Then show the few products given for this email and say plainly who or what each one is for, using the words of the store and its customers. Make it easy to look around again. No discount, no pressure and no guilt.',
        look: { role: ['first_touch', 'single'] },
        products: 3,
        // FLOW-SHARP-001: the owner wants the offer in the first email too.
        offer: {
          pick: 'lowest',
          angle:
            'Say in one warm line that it has been a while, and give the store’s discount code as a welcome back. Then show the few products given for this email and say plainly who or what each one is for, using the words of the store and its customers. Make it easy to look around again. No pressure, no guilt and no deadline.'
        }
      },
      {
        waitHours: 97 * 24,
        title: 'Why people come back',
        goal: 'Remind the reader why they chose this store.',
        angle:
          'Say what makes this brand worth coming back to, using what this store and its customers say. One reason, told well, and one way back to the store. Do not repeat the email before it and offer no discount.',
        look: { role: ['final_touch', 'follow_up', 'single'] },
        offer: {
          // More than the first email when the store has a higher code.
          pick: 'highest',
          angle:
            'Lead with the store’s discount code as a warm reason to come back. Then say what makes this brand worth coming back to, using what this store and its customers say. One way back to the store, no pressure and no deadline.'
        }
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
    reentryDays: 0,
    noSubscribers: true,
    emailTypes: ['winback', 'story', 'social_proof', 'education'],
    reader: {
      product: null,
      did: 'They ordered from this store about six months ago and have not ordered since. GROS does not know here what they bought, how many times they ordered before or why they stayed away.',
      link: 'the store',
      say: ['it has been a while', 'since your last order', 'welcome back'],
      ...awayReader
    },
    steps: [
      {
        waitHours: 180 * 24,
        title: 'It has been a while',
        goal: 'Open the door again for a customer who stayed away for months.',
        angle:
          'Warm and personal. Say it has been a while, then show what makes the product worth coming back to, with the few products given for this email and the words of the store and its customers. Near the end, say plainly how to get help if something was not right. Do not ask for an answer the store cannot handle, and do not blame the reader.',
        look: { role: ['first_touch', 'single'] },
        products: 3,
        offer: {
          pick: 'highest',
          angle:
            'Warm and personal. Say it has been a while and lead with the store’s discount code for their next order: how much it takes off and how to use it. Then show what makes the product worth coming back to, with the few products given for this email and the words of the store and its customers. Near the end, say plainly how to get help if something was not right. No deadline and no blame.'
        }
      },
      {
        waitHours: 194 * 24,
        title: 'One good reason to come back',
        goal: 'Give the reader one strong reason to look again.',
        angle:
          'Show the few products given for this email with the strongest fact or customer words for each. Make choosing easy and leave prices out. No discount, no deadline and no goodbye.',
        look: { role: ['final_touch', 'follow_up', 'single'] },
        products: 3,
        offer: {
          pick: 'highest',
          angle:
            'Lead with the one strongest reason to look again and the store’s discount code: how much it takes off and how to use it. Do not assume that the reader saw it before. Then show the few products given for this email with the strongest fact or customer words for each, so that choosing is easy. Leave prices out. No deadline and no goodbye.'
        }
      }
    ]
  },
  ...moreRecipes
}

/**
 * FLOW-115: a text in a flow. It has words only, so it needs no look and
 * shows no product.
 */
type TextStep = Pick<Step, 'title' | 'goal' | 'angle'> & {
  /** When the flow's words about its reader no longer hold this late. */
  reader?: { did: string; say: string[] }
}
type Planned = {
  waitHours: number
  /** Minutes on top of the hours: a text can go out after 10 minutes. */
  waitMinutes?: number
} & ({ email: number } | { text: TextStep })

/**
 * FLOW-115: the same flow with texts beside its emails, as the approved
 * design shows it. `email` is the place of an email in the recipe's own
 * steps, so both versions write the same emails. Left checkout has one text
 * and not the two of the design: US carriers allow one text per checkout a
 * person left, within 48 hours.
 */
export const textPlans: Partial<
  Record<FlowKind, { name: string; messages: Planned[] }>
> = {
  welcome: {
    name: 'Welcome, emails and texts',
    messages: [
      { waitHours: 0, email: 0 },
      {
        waitHours: 0,
        waitMinutes: 10,
        text: {
          title: 'A quick hello',
          goal: 'Greet the reader by text and open the door to the store.',
          angle:
            'Say hello in one warm sentence, in the brand’s own voice, and say in a few words what this store is about. The link leads into the store.'
        }
      },
      { waitHours: 48, email: 1 },
      {
        waitHours: 120,
        text: {
          title: 'A good place to start',
          goal: 'Help the reader take a first look around.',
          angle:
            'One friendly line that invites the reader to look around, with one true reason. No product names and no pressure.'
        }
      }
    ]
  },
  checkout: {
    name: 'Checkout, text first',
    messages: [
      {
        waitHours: 0,
        waitMinutes: 30,
        text: {
          title: 'Pick up where they left off',
          goal: 'Bring the reader back to the checkout they started.',
          angle:
            'Say in one friendly sentence that if they still want what they picked, the link takes them back to their checkout. They can have finished it by now, so never say that it is unfinished. No pressure and no discount.'
        }
      },
      { waitHours: 3, email: 0 },
      { waitHours: 24, email: 1 }
    ]
  },
  cart: {
    name: 'Cart, email and text',
    messages: [
      { waitHours: 1, email: 0 },
      {
        waitHours: 4,
        text: {
          title: 'A short reminder',
          goal: 'Bring the reader back to the product they left.',
          angle:
            'Say in one friendly sentence that if they still want what they picked, the link takes them back to it. They can have ordered by now, so never say that it is still in their cart. No pressure and no discount.'
        }
      },
      { waitHours: 24, email: 1 }
    ]
  },
  again: {
    name: 'Next order, emails and a text',
    messages: [
      { waitHours: 30 * 24, email: 0 },
      {
        waitHours: 33 * 24,
        text: {
          title: 'A friendly nudge',
          goal: 'Give a recent customer an easy way back to the store.',
          angle:
            'One light sentence that invites the reader to see what else the store has. Do not say they need more of anything or guess what they bought.'
        }
      },
      { waitHours: 37 * 24, email: 1 }
    ]
  },
  substart: {
    name: 'Subscription, emails and a text',
    messages: [
      { waitHours: 24, email: 0 },
      { waitHours: 5 * 24, email: 1 },
      {
        waitHours: 27 * 24,
        text: {
          title: 'A word of thanks',
          goal: 'Make the reader glad they subscribed.',
          angle:
            'Thank the reader for being a subscriber in one warm sentence. Do not mention their next box, a day or a price. It sells nothing.',
          reader: {
            did: 'They started a subscription almost a month ago and did not cancel it. GROS does not know what is in it, how many boxes they got or how they like it.',
            say: ['your subscription', 'glad you are with us', 'thank you']
          }
        }
      }
    ]
  },
  subfailed: {
    name: 'Payment failed, emails and texts',
    messages: [
      { waitHours: 0, email: 0 },
      {
        waitHours: 24,
        text: {
          title: 'The payment needs a look',
          goal: 'Help the reader fix the payment quickly.',
          angle:
            'Say calmly that a subscription payment did not go through. GROS does not know where they manage the subscription and the link leads to the store, so never let the words promise more than that. No alarm and no blame.'
        }
      },
      { waitHours: 72, email: 1 },
      {
        waitHours: 120,
        text: {
          title: 'A short reminder',
          goal: 'Remind the reader once more, in case they missed it.',
          angle:
            'A friendly reminder that the payment still needs a look, and that they can ignore this when they already fixed it. No threat and no deadline.'
        }
      }
    ]
  },
  winback: {
    name: 'Win back, emails and a text',
    messages: [
      { waitHours: 90 * 24, email: 0 },
      { waitHours: 97 * 24, email: 1 },
      {
        waitHours: 104 * 24,
        text: {
          title: 'A short hello',
          goal: 'Offer a customer who stayed away one easy way back.',
          angle:
            'One warm sentence that says it has been a while and that the store would be glad to see them again. No guilt, no discount and no goodbye.'
        }
      }
    ]
  }
}

/** One message a flow of this kind sends, with or without texts. */
export type PlannedMessage = {
  channel: 'email' | 'text'
  waitHours: number
  waitMinutes: number
  step: TextStep & Partial<Pick<Step, 'products' | 'offer'>>
  /** The email's place in the recipe; null for a text. */
  email: number | null
}
/**
 * FLOW-TEMPLATES-001: the messages of a template a super admin changed or
 * made, as the flow built from it keeps them. Not set: the recipe above.
 */
export const plannedStepSchema = z.object({
  channel: z.enum(['email', 'text']),
  waitHours: z.int().min(0).max(longestWait),
  waitMinutes: z.int().min(0).max(59),
  title: z.string(),
  goal: z.string(),
  angle: z.string(),
  products: z.int().min(1).max(3).optional(),
  offer: z
    .object({ pick: z.enum(['lowest', 'highest']), angle: z.string() })
    .optional(),
  reader: z.object({ did: z.string(), say: z.array(z.string()) }).optional()
})
export const flowPlanSchema = z
  .array(plannedStepSchema)
  .min(1)
  .max(mostMessages)
export type FlowPlan = z.infer<typeof flowPlanSchema>

const fromPlan = (plan: FlowPlan): PlannedMessage[] => {
  let emails = 0
  return plan.map(({ channel, waitHours, waitMinutes, ...step }) => ({
    channel,
    waitHours,
    waitMinutes,
    step,
    email: channel === 'email' ? emails++ : null
  }))
}

export function messagesOf(
  kind: FlowKind,
  texts = false,
  own?: FlowPlan | null
): PlannedMessage[] {
  if (own) return fromPlan(own)
  const { steps } = recipes[kind]
  const plan: Planned[] =
    (texts ? textPlans[kind]?.messages : null) ??
    steps.map((step, email) => ({ waitHours: step.waitHours, email }))
  return plan.map((m) => {
    const at = { waitHours: m.waitHours, waitMinutes: m.waitMinutes ?? 0 }
    return 'text' in m
      ? { ...at, channel: 'text', step: m.text, email: null }
      : { ...at, channel: 'email', step: steps[m.email]!, email: m.email }
  })
}

/** Which orders of a customer the flow is for; null: any. */
export const ordersFor = (kind: FlowKind) =>
  orderRanges[recipes[kind].slot] ?? null
/** Without orders in Klaviyo it would go on writing to people who bought. */
export const needsOrders = (kind: FlowKind) =>
  recipes[kind].stops.includes('order') || ordersFor(kind)?.most === 0

/** What has to happen before the first email goes out. */
export const sendsWhen = (kind: FlowKind) =>
  recipes[kind].restock
    ? 'the product they asked for is back in stock'
    : recipes[kind].startWords

/** When an email is sent, in a few words. */
export const emailAt = (kind: FlowKind, waitHours: number, minutes = 0) => {
  if (recipes[kind].restock && waitHours === 0 && minutes === 0)
    return 'Back in stock'
  // The owner can choose 36 hours (FLOW-118): that is not "Day 1".
  return minutes
    ? waitHours
      ? lasting(waitHours * 60 + minutes)
      : atWords(minutes / 60)
    : waitHours > 24 && waitHours % 24
      ? lasting(waitHours * 60)
      : atWords(waitHours)
}

/** What an email's saved row says about the flow it belongs to. */
export const flowStepSchema = z.object({
  flow: z.uuid(),
  kind: z.enum(flowKinds),
  /** Its place in the plan; an added message has the next free number. */
  position: z.int().min(1).max(30),
  of: z.int().min(1).max(6),
  waitHours: z.int().min(0).max(longestWait),
  /** FLOW-115: the flow was built with texts, so its places count them too. */
  texts: z.boolean().optional(),
  waitMinutes: z.int().min(0).max(59).optional(),
  /** FLOW-118: the places of messages the owner took out of the flow. */
  removed: z.array(z.int()).optional(),
  /**
   * FLOW-121: the owner added this message by chat, so it is in no plan;
   * `about` is what they said it is about.
   */
  added: z
    .object({
      channel: z.enum(['email', 'text']),
      about: z.string().nullable()
    })
    .optional(),
  /** Its place as it is sent, in a flow with an added message. */
  nth: z.int().optional(),
  /** And its place among the emails, or among the texts. */
  own: z.object({ nth: z.int(), of: z.int() }).optional(),
  /** What the other added messages are about. */
  beside: z.array(z.string()).optional(),
  /** The look the flow was built with (FLOW-105); none for older flows. */
  pack: z.enum(packKeys).nullish().catch(null),
  /** The messages of the admin's template it was built from. */
  plan: flowPlanSchema.nullish().catch(null)
})
export type FlowStep = z.infer<typeof flowStepSchema>

export function flowStepOf(checkpoint: unknown): FlowStep | null {
  const read = z.object({ journeyFlow: flowStepSchema }).safeParse(checkpoint)
  return read.success ? read.data.journeyFlow : null
}

type Channel = PlannedMessage['channel']
/** What a message the owner added is called: what they said it is about. */
export const addedTitle = (channel: Channel, about: string | null) =>
  about
    ? about.charAt(0).toUpperCase() + about.slice(1)
    : channel === 'text'
      ? 'A text you added'
      : 'An email you added'

/**
 * FLOW-121: what Claude is told about a message no plan knows. The owner's
 * own words go beside it as `owner_wish`.
 */
function addedStep({
  channel,
  about
}: NonNullable<FlowStep['added']>): PlannedMessage['step'] {
  return {
    title: addedTitle(channel, about),
    goal: about
      ? 'Tell the reader about what the store owner asked for.'
      : 'Give the reader one more good reason to come to the store.',
    angle: about
      ? 'The owner added this message. Make it about owner_wish and nothing else, using what this store says about itself. No discount and no pressure.'
      : 'The owner added this message. Pick one true thing about this store that no other message of the flow is about, from what this store says about itself, and keep to it. No discount and no pressure.'
  }
}

/** Every message the flow of this one was built with. */
export const planOf = (step: Pick<FlowStep, 'kind' | 'texts' | 'plan'>) =>
  messagesOf(step.kind, step.texts, step.plan)

const plannedMessage = (step: FlowStep) =>
  step.added
    ? { channel: step.added.channel, step: addedStep(step.added) }
    : (planOf(step)[step.position - 1] ?? null)
const goesOutAt = (step: FlowStep, plan?: PlannedMessage) =>
  plan?.waitHours === step.waitHours &&
  plan.waitMinutes === (step.waitMinutes ?? 0)
/** The owner chose the time, and not the plan (FLOW-118, FLOW-121). */
export const timeChanged = (step: FlowStep) => {
  if (step.added) return true
  const plan = planOf(step)[step.position - 1]
  return !!plan && !goesOutAt(step, plan)
}
/**
 * FLOW-TEMPLATES-001: an admin's template sends this message at another time
 * than GROS's own recipe, whose words about the reader can name that time.
 */
export const timeOfTemplate = (step: FlowStep) =>
  !!step.plan &&
  !goesOutAt(step, messagesOf(step.kind, step.texts)[step.position - 1])
export const recipeStep = (step: FlowStep) => plannedMessage(step)?.step ?? null
/**
 * FLOW-121: what an added message has to say more, in get_job. What the
 * other messages are about, so that it is not about the same again.
 */
export const addedBrief = (step: FlowStep) =>
  step.added
    ? {
        owner_wish: step.added.about,
        other_messages: [
          ...planOf(step).flatMap((m, i) =>
            step.removed?.includes(i + 1) ? [] : [m.step.title]
          ),
          ...(step.beside ?? [])
        ]
      }
    : step.beside
      ? { other_messages: step.beside }
      : {}
/** Is this design job a text, and not an email? */
export const isTextStep = (step: FlowStep | null) =>
  !!step && plannedMessage(step)?.channel === 'text'

export type Look = {
  id: string
  emailType: string
  role: string
  quality: number
}

/** The better design first, for this flow and this place in a sequence. */
function byLook(kind: FlowKind, roles: readonly string[], used: Set<string>) {
  const rank = (list: readonly string[], value: string) => {
    const at = list.indexOf(value)
    return at < 0 ? list.length : at
  }
  const { emailTypes } = recipes[kind]
  return (a: Look, b: Look) =>
    Number(used.has(a.id)) - Number(used.has(b.id)) ||
    rank(emailTypes, a.emailType) - rank(emailTypes, b.emailType) ||
    rank(roles, a.role) - rank(roles, b.role) ||
    b.quality - a.quality ||
    a.id.localeCompare(b.id)
}

/** For an email no recipe has a place for. */
const furtherRoles = ['follow_up', 'single', 'reminder', 'final_touch']

/**
 * The library design each email is laid out from: the right kind of email
 * first, then the place in a sequence, then the better design. Two emails
 * of one flow get different designs when the library has enough.
 */
export function pickLooks(
  kind: FlowKind,
  looks: Look[],
  /** How many emails: a template can have more or fewer than the recipe. */
  emails = recipes[kind].steps.length
): string[] | null {
  if (!looks.length) return null
  const used = new Set<string>()
  const { steps } = recipes[kind]
  return Array.from({ length: emails }, (_, i) => {
    const roles = steps[i]?.look.role ?? furtherRoles
    const [best] = [...looks].sort(byLook(kind, roles, used))
    used.add(best!.id)
    return best!.id
  })
}

/**
 * The look of an email the owner added (FLOW-121): one that no email of the
 * flow has, when the library has enough.
 */
export const pickAddedLook = (
  kind: FlowKind,
  looks: Look[],
  used: Iterable<string>
): string | null =>
  [...looks].sort(byLook(kind, furtherRoles, new Set(used)))[0]?.id ?? null
