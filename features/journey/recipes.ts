import { z } from 'zod'
import type { SignalKey, SlotKey } from './map'
import { packKeys } from './packs'

/**
 * FLOW-102: the flows GROS can build, as plain data. A recipe says when the
 * flow starts and stops and what each email is for; the client's own Claude
 * designs each email as its own job (docs/FLOW_LEFT_A_CART_PLAN.md).
 */
export const flowKinds = ['cart'] as const
export type FlowKind = (typeof flowKinds)[number]

type Step = {
  /** Hours after the event that starts the flow. */
  waitHours: number
  title: string
  goal: string
  angle: string
  /** Words for the email library: the kind of email whose look fits. */
  look: { role: string[] }
}

export const recipes: Record<
  FlowKind,
  {
    slot: SlotKey
    name: string
    starts: SignalKey
    startWords: string
    stops: SignalKey[]
    stopWords: string
    /** Library email types whose layout suits this flow, best first. */
    emailTypes: string[]
    steps: Step[]
  }
> = {
  cart: {
    slot: 'cart',
    name: 'Left a cart',
    starts: 'cart',
    startWords: 'someone adds to cart',
    stops: ['checkout', 'order'],
    stopWords: 'they start checkout or place an order',
    emailTypes: ['abandoned_cart', 'abandoned_checkout', 'browse_abandonment'],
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
