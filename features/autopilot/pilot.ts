import { z } from 'zod'

/**
 * ASK-CHAT-001: what the owner asked for in his own words, so he never has to
 * look for a button. The model only says what it heard; the app does it with
 * his own login and its own checks, and only for a campaign on his screen.
 */
export const pilotSchema = z.object({
  do: z.enum([
    'final',
    'keep',
    'skip',
    'change',
    'move',
    'stop',
    'undo',
    'finish',
    'drafts',
    'off'
  ]),
  /** The id of the campaign; null for finish, drafts and off. */
  id: z.string().max(120).nullable().default(null),
  /** What he wants different, for keep and change. */
  wish: z.string().max(400).nullable().default(null),
  /** The new day, for move. */
  date: z.string().max(10).nullable().default(null)
})
export type Pilot = z.infer<typeof pilotSchema>
export const pilotHeard = pilotSchema.nullable().catch(null)

/** These let an email reach customers, so a maybe is never a yes. */
export const sends = (pilot: Pilot) =>
  pilot.do === 'final' || pilot.do === 'finish'

const yes =
  /\b(?:yes|yep|yeah|yup|ok|okay|sure|go|send|final|good|perfect|great|love|approved?|do it|take (?:it )?over|ship|you (?:decide|choose|pick|do)|your (?:call|choice)|up to you|handle|the rest)\b/
const maybe =
  /\?|\b(?:no|not|never|dont|cant|wont|isnt|but|if|unless|wait|hold|later|until|except|only|instead|change|make|move|first|before|after|when|maybe|think|almost|stop|skip|test|today|tonight|tomorrow|week|month|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|\d/

/**
 * His message is a plain yes by itself. Anything longer, with a question, a
 * condition, a day or a number gets one button to confirm instead.
 */
export function plainYes(message: string) {
  const words = message.toLowerCase().replace(/['’]/g, '').trim()
  return (
    words.split(/\s+/).length <= 10 && yes.test(words) && !maybe.test(words)
  )
}
