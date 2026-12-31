/**
 * UI-BRAND-12: the owner's three tone sliders. They fine tune the brand's
 * writing style and win where the two differ; a slider he never touched
 * says nothing, so the style decides alone.
 */
export const toneScales = [
  {
    key: 'formality',
    label: 'Formality',
    low: 'Casual',
    high: 'Formal',
    words: [
      'very casual',
      'casual',
      'neither casual nor formal',
      'formal',
      'very formal'
    ]
  },
  {
    key: 'energy',
    label: 'Energy',
    low: 'Calm',
    high: 'Loud',
    words: [
      'very calm',
      'calm',
      'neither calm nor loud',
      'loud and energetic',
      'very loud and energetic'
    ]
  },
  {
    key: 'warmth',
    label: 'Warmth',
    low: 'Cool',
    high: 'Warm',
    words: [
      'cool and matter-of-fact',
      'a little cool',
      'neither cool nor warm',
      'warm',
      'very warm'
    ]
  }
] as const
export type ToneKey = (typeof toneScales)[number]['key']
/** 1 to 5, or null where he set nothing. */
export type Tone = Record<ToneKey, number | null>
export const toneSteps = [1, 2, 3, 4, 5] as const
export const noTone: Tone = { formality: null, energy: null, warmth: null }

/** "very casual, warm"; null when no slider is set. */
export function toneWords(tone: Tone | null | undefined): string | null {
  const set = toneScales.flatMap(({ key, words }) => {
    const word = words[(tone?.[key] ?? 0) - 1]
    return word ? [word] : []
  })
  return set.length ? set.join(', ') : null
}

/** What a writer reads: the words, and that they win over the style. */
export const toneForWriters = (words: string) =>
  `The owner set the tone himself: ${words}. Where the writing style or an example sounds different, this wins.`
