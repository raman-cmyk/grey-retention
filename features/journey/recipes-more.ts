import { signals } from './map'
import type { FlowKind, Recipe } from './recipes'
import {
  anyOf,
  arrivedAlready,
  codes,
  firstOrder,
  goodbyes,
  onADay,
  sentAlready,
  stated,
  stockClaims
} from './untrue'

/**
 * FLOW-114: the flows for every other place on the journey, so each one has
 * a Build button. Short on purpose: most are one email, at the one moment
 * the reader waits for it. GROS says only what the starting event says: a
 * shipped order has not arrived, and nobody knows when the next box comes.
 */
const refunds = {
  names: /^(?:refunded order|order refunded)$/i,
  missing:
    'Your store sends no refunds to Klaviyo, so people who get their money back get these emails too.'
}
const cancels = {
  names: signals.subCancelled.pattern,
  missing:
    'Your store sends no cancelled subscriptions to Klaviyo, so people who cancel get these emails too.'
}
const noRecent = { signals: [], days: 1 }

const noOffer = 'Never mention a code, a discount or a gift.'
const receipt =
  'Leave out prices, order numbers and anything that looks like a receipt: the store sends its own.'
const paid = 'The reader has paid for this already.'
const orderLink =
  'the page of the product they ordered when the store sends that link, or the store'

const subscriber = {
  product: null,
  link: 'the store'
} as const
const subAvoid = `${noOffer} Never name what is in the box, a price, or a day it ships, arrives or is charged: GROS does not know. Never say how to change, skip, pause or cancel unless the store says it; say how to get help instead.`

export const moreRecipes: Record<
  Exclude<
    FlowKind,
    'cart' | 'checkout' | 'browse' | 'welcome' | 'order' | 'winback' | 'lasttry'
  >,
  Recipe
> = {
  visit: {
    slot: 'active',
    name: 'Visited and left',
    starts: 'active',
    startWords: 'someone visits your store',
    stops: ['order'],
    recentStops: { signals: ['viewed', 'cart', 'checkout'], days: 3 },
    stopWords:
      'they view a product, add to cart, start checkout or place an order',
    emailTypes: ['browse_abandonment', 'education', 'social_proof', 'story'],
    reader: {
      product: null,
      did: 'They visited the store and left, and the store saw them open no product. GROS does not know what they were looking for or whether they ordered before.',
      link: 'the store',
      say: [
        'a good place to start',
        'have a look around',
        'when you are ready'
      ],
      avoid: `${noOffer} Never say or hint that the store saw them visit: many readers find that unpleasant. Never say anything is in their cart, saved or reserved, or that this would be their first order.`,
      untrue: anyOf(firstOrder, codes, [
        "(?:we|i)(?:[’']ve)? (?:saw|seen|noticed|spotted) (?:that )?you",
        "(?:you|you[’']ve) (?:recently |just )?(?:visited|stopped by|dropped by|been browsing|were (?:just |recently )?(?:browsing|here|looking))",
        '(?:thanks|thank you) for (?:visiting|stopping by|dropping by|browsing|(?:your|the) visit)',
        'your (?:last |recent |latest )?visit\\b',
        "your (?:shopping )?(?:cart|bag|basket)(?:['’]s| is| are)",
        '(?:saved|reserved|held) for you\\b'
      ])
    },
    steps: [
      {
        waitHours: 24,
        title: 'A good place to start',
        goal: 'Help someone who looked around find a place to start.',
        angle:
          'Show the few products given for this email and say plainly who or what each one is for, using the words of the store and its customers. Light and useful, like a good shop assistant. Do not mention a visit and leave prices out.',
        look: { role: ['first_touch', 'single'] },
        products: 3
      }
    ]
  },
  restock: {
    slot: 'backInStock',
    name: 'Back in stock',
    starts: 'backInStock',
    startWords: 'someone asks for a sold-out product',
    restock: true,
    // They can ask for two products in one week, and wait for both.
    reentryDays: 0,
    // Someone who buys another thing while they wait still wants to know.
    stops: [],
    recentStops: noRecent,
    stopWords: null,
    emailTypes: ['back_in_stock', 'browse_abandonment', 'product_drop'],
    reader: {
      product: 'asked for while it was sold out',
      did: 'They asked to be told when a sold-out product is back, and it is back now.',
      link: 'the page of the product they asked for',
      say: ['it is back', 'what you were waiting for', 'the one you asked for'],
      avoid: `Never say how many there are, that it sells fast or can sell out again, that one is kept for them, or that the price is the same: GROS does not know. ${noOffer}`,
      untrue: anyOf(stockClaims, codes),
      noPrice: 'The price can have changed while it was sold out.'
    },
    steps: [
      {
        waitHours: 0,
        title: 'It is back',
        goal: 'Tell the reader that the product they asked for is back.',
        angle:
          'Say in the first line that it is back, show the product and make it one tap to get to it. Nothing else: this is the email they asked for. No pressure and no discount.',
        look: { role: ['single', 'first_touch'] }
      }
    ]
  },
  firstproduct: {
    slot: 'firstProduct',
    name: 'Pick your first product',
    starts: null,
    startWords: 'someone joins your list',
    // Only for people without any order, checked before each email.
    stops: [],
    recentStops: noRecent,
    stopWords: 'they place an order',
    emailTypes: ['education', 'social_proof', 'welcome', 'story'],
    reader: {
      product: null,
      did: 'They joined the store’s email list a week or two ago, and the store has no order from them. GROS does not know what they looked at.',
      link: 'the store',
      say: ['where to start', 'the right one for you', 'when you are ready'],
      avoid: `${noOffer} Never say this would be their first order: they may have ordered with another address.`,
      untrue: anyOf(firstOrder, codes)
    },
    steps: [
      {
        waitHours: 7 * 24,
        title: 'Which one is for you',
        goal: 'Help the reader choose the product that fits them.',
        angle:
          'Help the reader choose between the few products given for this email: one short line for each that says who it suits or what it solves, using what this store says about itself. A simple guide, not a sales page. Leave prices out.',
        look: { role: ['follow_up', 'single'] },
        products: 3
      },
      {
        waitHours: 14 * 24,
        title: 'What customers say',
        goal: 'Let other customers take away the last doubt.',
        angle:
          'Let customer words do the talking, exactly as they were given. When there are none, answer the questions people ask before they buy, such as shipping and returns, using what this store says about itself. One way into the store. Never invent a review, a name or a number.',
        look: { role: ['final_touch', 'follow_up', 'single'] }
      }
    ]
  },
  shipped: {
    slot: 'shipped',
    name: 'On its way',
    starts: 'shipped',
    startWords: 'an order ships',
    stops: [],
    recentStops: noRecent,
    stopWords: null,
    emailTypes: ['order_update', 'post_purchase', 'education'],
    reader: {
      product: 'ordered',
      did: 'Their order was just sent. It can hold more than one product, and the email shows the first one. GROS does not know when it arrives or how to follow it.',
      link: orderLink,
      say: ['your order', 'what you ordered', 'on its way'],
      avoid: `${noOffer} Never say it has arrived, when it arrives or how long it takes, and never offer a tracking link: the store’s own shipping email has it. Never say everything they ordered is in it, or that this is their first order. ${receipt}`,
      untrue: anyOf(arrivedAlready, onADay, firstOrder, codes, [
        'track (?:it|your|the|my)\\b',
        'tracking (?:link|number|code)\\b'
      ]),
      noPrice: paid
    },
    steps: [
      {
        waitHours: 0,
        title: 'It is on its way',
        goal: 'Make the reader look forward to what is coming.',
        angle:
          'Say that it is on its way, show it, and give one thing to look forward to or get ready, using only facts that are true for every product of the store. Short and glad. It sells nothing.',
        look: { role: ['single', 'first_touch'] }
      }
    ]
  },
  delivered: {
    slot: 'delivered',
    name: 'Delivered',
    starts: 'delivered',
    startWords: 'an order arrives',
    stops: [],
    stopEvents: [refunds],
    recentStops: noRecent,
    stopWords: 'they get a refund',
    emailTypes: ['post_purchase', 'education', 'order_update'],
    reader: {
      product: 'ordered',
      did: 'The delivery service says their order arrived a day ago. It can hold more than one product, and the email shows the first one.',
      link: orderLink,
      say: ['your order', 'what you ordered', 'now that it is here'],
      avoid: `${noOffer} Never say that they opened or used it already, or that this is their first order. ${receipt}`,
      untrue: anyOf(firstOrder, codes),
      noPrice: paid
    },
    steps: [
      {
        waitHours: 24,
        title: 'A good start',
        goal: 'Help the reader have a good first time with what they ordered.',
        angle:
          'Give the one or two things worth knowing for the first use, using only facts that are true for every product of the store, because the product can be any of them. When there are none, say how to get help if something is not right. Do not sell.',
        look: { role: ['first_touch', 'single'] }
      }
    ]
  },
  checkin: {
    slot: 'checkIn',
    name: 'Check in and ask for a review',
    starts: 'shipped',
    startWords: 'an order ships',
    stops: [],
    stopEvents: [refunds],
    recentStops: noRecent,
    stopWords: 'they get a refund',
    // Not after every order, and never after every box of a subscription.
    reentryDays: 180,
    noSubscribers: true,
    emailTypes: ['review_request', 'post_purchase', 'survey'],
    reader: {
      product: 'ordered',
      did: 'Their order was sent three weeks ago. It can hold more than one product, and the email shows the first one. GROS does not know whether it arrived or how they like it.',
      link: orderLink,
      say: ['your order', 'what you ordered', 'how you like it'],
      avoid: `${noOffer} Never say that they love it, that it has arrived for sure, or that this is their first order. Never promise a reward for a review, ask only for a good one, or say where a review form is. ${receipt}`,
      untrue: anyOf(arrivedAlready, firstOrder, codes, [
        '(?:5|five)[- ]stars?\\b',
        '(?:reward|points|discount|gift|credit)s? (?:for|when) (?:your|a|you) (?:review|leave|write|share)'
      ]),
      noPrice: paid
    },
    steps: [
      {
        waitHours: 21 * 24,
        title: 'How do you like it',
        goal: 'Ask for an honest opinion and catch a problem early.',
        angle:
          'Ask how they like what they ordered and invite a few honest words about it. Say just as plainly how to get help if something is not right, using what this store says about itself. One short question, one button, no reward.',
        look: { role: ['single', 'follow_up'] }
      }
    ]
  },
  again: {
    slot: 'again',
    name: 'Next order',
    starts: 'order',
    startWords: 'someone places an order',
    stops: ['order'],
    recentStops: noRecent,
    stopWords: 'they order again',
    reentryDays: 0,
    noSubscribers: true,
    emailTypes: ['cross_sell', 'replenishment', 'education', 'social_proof'],
    reader: {
      product: null,
      did: 'They ordered from this store about a month ago and have not ordered since. GROS does not know here what they bought, whether it is used up or how many times they ordered before.',
      link: 'the store',
      say: ['what to try next', 'since your last order', 'goes well with'],
      avoid: `${noOffer} Never name or guess what they bought, say it is running out, or say that was their first order. Never call a product new or back in stock unless the store says so.`,
      untrue: anyOf(firstOrder, codes, [
        "(?:you[’']re|you are|you must be|you may be|you might be) (?:probably |almost )?(?:running (?:low|out)|out of)",
        '(?:running low|time to (?:restock|refill|reorder))\\b(?![^.!?\\n]*\\?)'
      ])
    },
    steps: [
      {
        waitHours: 30 * 24,
        title: 'What to try next',
        goal: 'Give a recent customer a good reason for the next order.',
        angle:
          'Show the few products given for this email as good ones to try next and say plainly who or what each one is for, using the words of the store and its customers. Some readers may have one of them already, so do not call them new to the reader. No discount and no pressure.',
        look: { role: ['first_touch', 'single'] },
        products: 3
      },
      {
        waitHours: 37 * 24,
        title: 'One thing worth knowing',
        goal: 'Stay useful so the reader thinks of this store first.',
        angle:
          'Share one useful thing about using, choosing or looking after what this store sells, using what this store says about itself. Then one way back to the store. Do not repeat the email before it.',
        look: { role: ['follow_up', 'single'] }
      }
    ]
  },
  second: {
    slot: 'second',
    name: 'Second order thank you',
    starts: 'order',
    startWords: 'someone places their second order',
    stops: [],
    recentStops: noRecent,
    stopWords: null,
    reentryDays: null,
    noSubscribers: true,
    emailTypes: ['post_purchase', 'loyalty', 'story'],
    reader: {
      product: 'ordered',
      did: 'They placed a second order. It can hold more than one product, and the email shows the first one. GROS does not know when it ships or arrives.',
      link: orderLink,
      say: ['your order', 'good to have you back', 'you came back'],
      avoid: `${noOffer} Never say the order has shipped, is on its way or has arrived, or how long it takes: GROS does not know. Never say the product shown is the only one they ordered. ${receipt}`,
      untrue: anyOf(firstOrder, codes, sentAlready, arrivedAlready),
      noPrice: paid
    },
    steps: [
      {
        waitHours: 0,
        title: 'Good to have you back',
        goal: 'Make the reader feel that coming back was noticed.',
        angle:
          'Thank them for coming back, in the brand’s own voice, and show what they ordered. One warm, personal thought about what a second order means to this store. It sells nothing, promises nothing and does not repeat the store’s order confirmation.',
        look: { role: ['single', 'first_touch'] }
      }
    ]
  },
  best: {
    slot: 'best',
    name: 'Best customer thank you',
    starts: 'order',
    startWords: 'someone places a third order or a later one',
    stops: [],
    recentStops: noRecent,
    stopWords: null,
    // Not after every order: twice a year still feels meant.
    reentryDays: 180,
    emailTypes: ['loyalty', 'post_purchase', 'story'],
    reader: {
      product: 'ordered',
      did: 'They ordered three times or more. GROS does not know whether any of it came through a subscription. This order can hold more than one product, and the email shows the first one. GROS does not know when it ships or arrives.',
      link: orderLink,
      say: ['your order', 'one of our best customers', 'thank you for staying'],
      avoid: `${noOffer} Never say how many orders they placed, or give them a status, points or early access: GROS does not know of any. Never say the order has shipped, is on its way or has arrived. ${receipt}`,
      untrue: anyOf(firstOrder, codes, sentAlready, arrivedAlready, [
        'your (?:second|third|fourth|fifth|\\d+(?:nd|rd|th)) (?:order|purchase)\\b',
        "you(?:[’']ve| have) (?:now )?(?:ordered|bought|shopped)(?: \\w+){0,3}? (?:\\d+|two|three|four|five|six|seven|eight|nine|ten) times\\b",
        "(?:you[’']re|you are|welcome to) (?:now |officially )?(?:a |an |our |the )?(?:vip|insider|gold|platinum)",
        '(?:as (?:a|an|one of our)|(?:our|the)) (?:vips?|insiders?|(?:gold|platinum)(?: \\w+)?)\\b',
        '(?:early access|your points|points balance|reward points)\\b'
      ]),
      noPrice: paid
    },
    steps: [
      {
        waitHours: 0,
        title: 'A real thank you',
        goal: 'Thank a loyal customer without asking for anything.',
        angle:
          'A short personal thank you from the store to one of its best customers. Show what they ordered, say what their support makes possible using what this store says about itself, and stop there. It sells nothing, promises nothing and asks for nothing.',
        look: { role: ['single', 'first_touch'] }
      }
    ]
  },
  substart: {
    slot: 'subStarted',
    name: 'Subscription welcome',
    starts: 'subStarted',
    startWords: 'someone starts a subscription',
    stops: [],
    stopEvents: [cancels],
    recentStops: noRecent,
    stopWords: 'they cancel it',
    emailTypes: ['welcome', 'post_purchase', 'education'],
    reader: {
      ...subscriber,
      did: 'They started a subscription a day ago. GROS does not know what is in it, what it costs or when the next box ships. The store sends its own order confirmation.',
      say: ['your subscription', 'glad you are in', 'your next box'],
      avoid: subAvoid,
      untrue: anyOf(codes, sentAlready, arrivedAlready, onADay)
    },
    steps: [
      {
        // Their order starts Thank you in the same minute.
        waitHours: 24,
        title: 'Welcome, and what happens next',
        goal: 'Make the reader glad they subscribed and sure of what happens.',
        angle:
          'Welcome them as a subscriber and say what being one means here, using what this store says about itself. Say plainly how to get help or make a change. Short, warm and clear. It sells nothing.',
        look: { role: ['first_touch', 'single'] }
      },
      {
        waitHours: 5 * 24,
        title: 'How to get the most from it',
        goal: 'Help the reader make this part of their routine.',
        angle:
          'Give a few simple tips that make what this store sells part of a routine, using only facts that are true for every product of the store. When there are too few, tell one true part of the brand’s story. Do not sell.',
        look: { role: ['follow_up', 'single'] }
      }
    ]
  },
  subcheckin: {
    slot: 'subCheckIn',
    name: 'How is it going',
    starts: 'subStarted',
    startWords: 'someone starts a subscription',
    stops: [],
    stopEvents: [cancels],
    recentStops: noRecent,
    stopWords: 'they cancel it',
    emailTypes: ['survey', 'post_purchase', 'education', 'story'],
    reader: {
      ...subscriber,
      did: 'They started a subscription three weeks ago and did not cancel it. GROS does not know how many boxes they got or how they like it.',
      say: ['your subscription', 'how it is going', 'so far'],
      avoid: subAvoid,
      untrue: anyOf(codes, onADay)
    },
    steps: [
      {
        waitHours: 21 * 24,
        title: 'How is it going',
        goal: 'Catch a doubt before it turns into a cancellation.',
        angle:
          'Ask how it is going so far and say plainly that too much, too little or the wrong pick can be put right, and how to get help, using what this store says about itself. One short question, no selling. Do not bring up cancelling.',
        look: { role: ['single', 'follow_up'] }
      }
    ]
  },
  subupcoming: {
    slot: 'subUpcoming',
    name: 'Box ships soon',
    starts: 'subUpcoming',
    startWords: 'a next box is coming up',
    stops: [],
    recentStops: noRecent,
    stopWords: null,
    // Before every box.
    reentryDays: 0,
    emailTypes: ['order_update', 'replenishment', 'service'],
    reader: {
      ...subscriber,
      did: 'Their next subscription box is coming up. GROS does not know the day, what is in it or what it costs.',
      say: ['your next box', 'coming up soon', 'before it ships'],
      avoid: subAvoid,
      untrue: anyOf(codes, sentAlready, arrivedAlready, onADay)
    },
    steps: [
      {
        waitHours: 0,
        title: 'Your next box is coming up',
        goal: 'Let the reader know in time, so the box is no surprise.',
        angle:
          'Say that the next box is coming up soon and that now is the time to change something, and say how to get help with that, using what this store says about itself. They get this before every box, so keep it short, calm and useful, with nothing that gets old.',
        look: { role: ['single', 'reminder'] }
      }
    ]
  },
  subskipped: {
    slot: 'subSkipped',
    name: 'Skipped a box',
    starts: 'subSkipped',
    startWords: 'someone skips or pauses a box',
    stops: [],
    stopEvents: [cancels],
    recentStops: noRecent,
    stopWords: 'they cancel their subscription',
    emailTypes: ['service', 'education', 'story', 'replenishment'],
    reader: {
      ...subscriber,
      did: 'They skipped a box or paused their subscription a day ago. It is not cancelled. GROS does not know why, or which of the two it was.',
      say: ['your subscription', 'no problem at all', 'when you are ready'],
      avoid: `${subAvoid} Never say the subscription is cancelled. Never say that they skipped or that they paused: say "a break". Never make them feel bad about it.`,
      untrue: anyOf(codes, onADay, [
        "you(?:[’']ve)? (?:have |just )?(?:cancell?ed|paused|skipped)\\b",
        'subscription (?:is|was|has been)(?: now)? (?:cancell?ed|over|stopped|paused|on hold)'
      ])
    },
    steps: [
      {
        waitHours: 24,
        title: 'No problem',
        goal: 'Keep a subscriber who needs a break.',
        angle:
          'Say that a break is fine and nothing else is needed. Then one useful thing: how to use up what they have, or how to get help if the pace or the pick is not right, using what this store says about itself. Calm and short, no selling and no guilt.',
        look: { role: ['single', 'first_touch'] }
      }
    ]
  },
  subfailed: {
    slot: 'subFailed',
    name: 'Payment failed',
    starts: 'subFailed',
    startWords: 'a subscription payment fails',
    // A payment that works makes an order.
    stops: ['order'],
    stopEvents: [cancels],
    recentStops: noRecent,
    stopWords: 'an order goes through or they cancel',
    // Boxes come every month: a next failure must count again.
    reentryDays: 14,
    emailTypes: ['account', 'service', 'order_update'],
    reader: {
      ...subscriber,
      did: 'A payment for their subscription did not go through. GROS does not know why, how much it was or whether the store tries again.',
      say: ['your payment', 'did not go through', 'your subscription'],
      avoid: `${subAvoid} Never say why the payment failed, that the card is expired or declined, that the store tries again, or that the subscription is stopped or will be. Never ask for card details in the email or a reply.`,
      untrue: anyOf(codes, onADay, [
        stated(
          '(?:card|payment) (?:has |is |was |has been )?(?:expired|declined|rejected|refused)'
        ),
        'subscription (?:is|was|has been|will be|gets)(?: now)? (?:cancell?ed|paused|stopped|on hold)',
        "(?:we|we[’']ll|we will) (?:will )?(?:try|retry|charge)(?: \\w+){0,3}? (?:again|tomorrow|later|soon)\\b",
        '(?:reply|send us|email us)(?: with)? (?:your )?(?:new )?card\\b'
      ])
    },
    steps: [
      {
        waitHours: 0,
        title: 'Your payment did not go through',
        goal: 'Help the reader fix the payment quickly.',
        angle:
          'Say calmly in the first line that a subscription payment did not go through, that this happens, and how to put it right, using what the store says about it. When it says nothing, say how to get help: GROS does not know where the subscription is managed, and the button leads to the store, so never let it promise more than that. No alarm, no blame, nothing else in the email.',
        look: { role: ['single', 'first_touch'] }
      },
      {
        waitHours: 72,
        title: 'A short reminder',
        goal: 'Remind the reader once, in case they missed it.',
        angle:
          'A friendly reminder that the payment still needs a look, with the same way to put it right and to get help. Say that they can ignore it if they already did. Shorter than the first email, and no threat.',
        look: { role: ['reminder', 'follow_up', 'single'] }
      }
    ]
  },
  subcancelled: {
    slot: 'subCancelled',
    name: 'Cancelled',
    starts: 'subCancelled',
    startWords: 'someone cancels a subscription',
    stops: [],
    stopEvents: [
      {
        // Started a new one, or took the old one up again.
        names: new RegExp(
          `${signals.subStarted.pattern.source}|(?:\\b|_)subscription[ _]?(?:reactivated|resumed)\\b`,
          'i'
        ),
        missing:
          'Your store sends no new subscriptions to Klaviyo, so people who start again get these emails too.'
      }
    ],
    recentStops: noRecent,
    stopWords: 'they start a new one',
    reentryDays: 90,
    emailTypes: ['winback', 'survey', 'story', 'service'],
    reader: {
      ...subscriber,
      did: 'They cancelled a subscription. GROS does not know why, or whether they have another one.',
      say: ['your subscription', 'thank you for being with us', 'any time'],
      avoid: `${subAvoid} Never ask them to stay or make them feel bad, never say this is the last email, and never say that a box still comes or does not come.`,
      untrue: anyOf(codes, onADay, goodbyes, [
        "(?:don[’']t|do not|please don[’']t) (?:go|leave)\\b",
        '(?:final|last) (?:box|e-?mail|message|note)\\b',
        "won[’']t hear from us\\b"
      ])
    },
    steps: [
      {
        waitHours: 24,
        title: 'Thank you, and what went wrong',
        goal: 'Part well and learn why.',
        angle:
          'Thank them for the time they were a subscriber. Ask in one short question what did not work and say how to tell the store, using what this store says about itself. Respect the choice: do not try to change their mind.',
        look: { role: ['single', 'first_touch'] }
      },
      {
        waitHours: 30 * 24,
        title: 'The door is open',
        goal: 'Make it easy to come back, without a subscription too.',
        angle:
          'Say that they are welcome any time, with a subscription or without one, and show the few products given for this email with one fact for each. Light and friendly. No discount and no guilt.',
        look: { role: ['final_touch', 'follow_up', 'single'] },
        products: 3
      }
    ]
  }
}
