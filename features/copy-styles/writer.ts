import { copyStyle, pickedVoice } from './styles'

/** The longest own words a writer is given. */
const maxOwnWords = 2000

/**
 * COPY-STYLE-001: how the owner chose his emails to sound, as every writer
 * gets it. `rule` travels with it, so a playbook edited in the admin before
 * this existed still says how to use it.
 */
export type WritingStyle = {
  name: string
  sounds: string
  length?: string
  humor?: string
  selling?: string
  do?: readonly string[]
  never?: readonly string[]
  rule: string
}

export const writingStyleRule =
  'The store owner chose this style: every line (subject, preview, headline, body, button) must sound like it, and a reader who knows two styles must be able to tell which one this is. It decides how things are said, never what is true: facts, offers, prices, dates and the owner’s own do’s and don’ts come first, and it never adds a story, a joke target, a discount or a deadline the data does not have. Where measured voice examples or a reference email sound different, this style wins. For bad news or an apology, stay calm and serious in any style.'

/** The style of a saved, approved voice; null when he has none. */
export function writingStyle(
  voice: string | null | undefined
): WritingStyle | null {
  const words = voice?.trim()
  if (!words) return null
  const pick = pickedVoice(words)
  const style = pick && pick !== 'own' ? copyStyle(pick) : null
  return style
    ? {
        name: style.name,
        sounds: style.voice,
        length: style.length,
        humor: style.humor,
        selling: style.selling,
        do: style.does,
        never: style.never,
        rule: writingStyleRule
      }
    : {
        name: 'The owner’s own words',
        sounds: [...words].slice(0, maxOwnWords).join(''),
        rule: writingStyleRule
      }
}
