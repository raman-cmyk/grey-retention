/**
 * WIN-IDEAS-001: what a past winner is worth for a new month. GROS takes each
 * of the best past emails apart into what can be used again, and turns that
 * into one new idea for the month that is planned. Nothing of the old moment
 * comes along: no code, price, date, event, season or sold-out product.
 * Shared by the server, the screen and the planner's text. Pure.
 */

/** What an idea only works with. `deadline`: an offer that really ends. */
export const ideaNeeds = ['nothing', 'offer', 'deadline'] as const
export type IdeaNeeds = (typeof ideaNeeds)[number]

/** What can be used again from one email. Free of its old moment. */
export type WinnerParts = {
  /** What made it work, in a few words: "Hidden discount to find". */
  element: string
  angle: string
  layout: string | null
  structure: string | null
  cta: string | null
  needs: IdeaNeeds
}

/** The old email and what it did. Only shown, never written from. */
export type WinnerFrom = {
  title: string
  date: string
  orders: number
  revenue: number | null
  revenuePerRecipient: number | null
  clickRate: number | null
  currency: string | null
}

export type MonthIdea = {
  title: string
  /** One sentence: what the new email does. */
  how: string
  /** The key date it is for: its name in the calendar. */
  event: string | null
  /** An exact product of the store, in stock. */
  product: string | null
  needs: IdeaNeeds
}

export type WinningIdea = WinnerParts & {
  /** The old email's Klaviyo message id. */
  id: string
  from: WinnerFrom
  /** The lists and segments it went to; null: not known. */
  audience: string[] | null
  /** Null: nothing of it fits this month. */
  idea: MonthIdea | null
}

export type WinningIdeas =
  | { state: 'ready'; ideas: WinningIdea[] }
  /** Not made for this month yet (`makeWinningIdeas` does). */
  | { state: 'waiting'; ideas: [] }
  | {
      state: 'unavailable'
      why: 'not_connected' | 'ai_off' | 'failed'
      ideas: []
    }

/** The most ideas on screen; a few more emails are read, as some never fit. */
export const mostIdeas = 4
export const mostWinners = 6

export const fitting = (ideas: readonly WinningIdea[]) =>
  ideas
    .filter((i): i is WinningIdea & { idea: MonthIdea } => i.idea !== null)
    .slice(0, mostIdeas)

export const needsWords: Record<IdeaNeeds, string | null> = {
  nothing: null,
  offer: 'Needs an offer',
  deadline: 'Needs an offer that ends'
}

const needsRule: Record<IdeaNeeds, string> = {
  nothing: '',
  offer: 'Only with an offer that is set up for this month; otherwise skip it.',
  deadline:
    'Only when an offer of this month really ends, on its last day; otherwise skip it.'
}

/** What GROS reads about the ideas the owner picked. */
export function winningIdeaLines(
  ideas: readonly WinningIdea[],
  picked: readonly string[]
): string[] {
  const chosen = fitting(ideas).filter((i) => picked.includes(i.id))
  if (!chosen.length) return []
  return [
    'Winning ideas to build on, each as a new email with its own new title. Never bring back an old email, its name, code, price, date or event:',
    ...chosen.map(({ idea, ...was }) =>
      [
        `- ${idea.title}: ${idea.how}`,
        idea.event && `For: ${idea.event}.`,
        idea.product && `Product: ${idea.product}.`,
        `Keep what worked: ${was.element}. Angle: ${was.angle}.`,
        was.layout && `Layout: ${was.layout}.`,
        was.structure && `Story: ${was.structure}.`,
        was.cta && `Button: ${was.cta}.`,
        was.audience?.length && `It went to: ${was.audience.join(', ')}.`,
        needsRule[idea.needs]
      ]
        .filter(Boolean)
        .join(' ')
        .replace(/\.{2,}/g, '.')
    )
  ]
}
