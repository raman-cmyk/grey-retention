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

/** Whole words: the text that goes to GROS with a month has a limit. */
const brief = (text: string, max: number) => {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  return cut.slice(0, Math.max(cut.lastIndexOf(' '), max / 2)).trim() + '…'
}

/**
 * What GROS reads about the winning ideas. The ones the owner picked are to
 * be made; without a pick, all that fit are offered in short and GROS
 * chooses.
 */
export function winningIdeaLines(
  ideas: readonly WinningIdea[],
  picked: readonly string[]
): string[] {
  const fit = fitting(ideas)
  const chosen = fit.filter((i) => picked.includes(i.id))
  const never =
    'Each is a new email with its own new title. Never bring back an old email, its name, code, price, date or event.'
  if (!chosen.length)
    return fit.length
      ? [
          `Winning ideas from his best past emails. Use the ones that make this month better. ${never}`,
          ...fit.map(({ idea, element }) =>
            [
              `- ${idea.title}: ${idea.how}.`,
              `What worked: ${element}.`,
              needsRule[idea.needs]
            ]
              .filter(Boolean)
              .join(' ')
          )
        ]
      : []
  return [
    `Winning ideas he picked: plan every one. ${never}`,
    ...chosen.map(({ idea, ...was }) =>
      [
        `- ${idea.title}: ${idea.how}.`,
        idea.event && `For: ${idea.event}.`,
        idea.product && `Product: ${idea.product}.`,
        `What worked: ${was.element}. Angle: ${brief(was.angle, 120)}.`,
        was.layout && `Layout: ${brief(was.layout, 120)}.`,
        was.structure && `Story: ${brief(was.structure, 120)}.`,
        was.cta && `Button: ${brief(was.cta, 80)}.`,
        was.audience?.length &&
          `It went to: ${brief(was.audience.join(', '), 80)}.`,
        needsRule[idea.needs]
      ]
        .filter(Boolean)
        .join(' ')
    )
  ]
}
