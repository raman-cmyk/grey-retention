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
 */
export const flowKinds = ['cart', 'checkout', 'browse', 'welcome'] as const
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
    /**
     * Stops that also count when they came shortly before: the person is in
     * the next flow along then, and nobody gets both. An order is not one of
     * them: someone who bought yesterday and leaves a cart today is a new
     * cart. Only Welcome counts one, because people also join the list while
     * they order. The days reach past this flow's last email.
     */
    recentStops: { signals: SignalKey[]; days: number }
    stopWords: string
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
      untrue: null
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
  }
}

/** What an email's saved row says about the flow it belongs to. */
export const flowStepSchema = z.object({
  flow: z.uuid(),
  kind: z.enum(flowKinds),
  position: z.int().min(1).max(6),
  of: z.int().min(1).max(6),
  waitHours: z.int().min(0).max(2160),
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
