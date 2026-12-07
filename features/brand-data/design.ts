/**
 * BDI-003 (brand data intake, part 3): the owner's design preferences,
 * where his website and design tokens cannot tell (`brand_design_preferences`,
 * written only through `set_design_preferences`):
 * - `style`: what leads, big pictures, a mix, or words;
 * - `photos`: the main photo edge to edge, or with space around it;
 * - `textEmails`: whether the 15-day plan may hold plain text emails.
 * "auto" lets GROS choose, as it did before. Spacing, corners and buttons
 * stay in the Brand book's design tokens; designs he likes stay in "Add
 * your own email".
 *
 * Pure: the read is in `./design-store`.
 */

export const designStyles = ['auto', 'pictures', 'balanced', 'words'] as const
export const photoStyles = ['auto', 'full', 'framed'] as const
export const textEmailChoices = ['auto', 'never'] as const

export type DesignStyle = (typeof designStyles)[number]
export type PhotoStyle = (typeof photoStyles)[number]
export type TextEmailChoice = (typeof textEmailChoices)[number]

export type DesignPreferences = {
  style: DesignStyle
  photos: PhotoStyle
  textEmails: TextEmailChoice
}

/** No row yet: GROS chooses all three, as before. */
export const defaultDesign: DesignPreferences = {
  style: 'auto',
  photos: 'auto',
  textEmails: 'auto'
}

/**
 * The Design preferences card's data: the choices, whether he saved any,
 * and the revision the page shows (0 before the first save), which a save
 * names so one from an older page is refused.
 */
export type DesignView = {
  prefs: DesignPreferences
  saved: boolean
  revision: number
}

/** Each choice in the owner's words (`name` is the assistant's). */
export function designChoices(name: string) {
  const auto = `Let ${name} choose`
  return {
    style: [
      ['auto', auto],
      ['pictures', 'Pictures first: big photos, few words'],
      ['balanced', 'Balanced: photos and words'],
      ['words', 'Words first: more text, smaller photos']
    ] as const satisfies readonly (readonly [DesignStyle, string])[],
    photos: [
      ['auto', auto],
      ['full', 'Edge to edge'],
      ['framed', 'With space around it']
    ] as const satisfies readonly (readonly [PhotoStyle, string])[],
    textEmails: [
      ['auto', `${name} may plan some (one in three at most)`],
      ['never', 'Never: every email is designed']
    ] as const satisfies readonly (readonly [TextEmailChoice, string])[]
  }
}

/** The saved choices in one line, for the Brand data checklist. */
export function designSummary(prefs: DesignPreferences): string {
  const parts = [
    prefs.style === 'pictures'
      ? 'pictures first'
      : prefs.style === 'words'
        ? 'words first'
        : prefs.style === 'balanced'
          ? 'balanced pictures and words'
          : '',
    prefs.photos === 'full'
      ? 'main photo edge to edge'
      : prefs.photos === 'framed'
        ? 'main photo with space around it'
        : '',
    prefs.textEmails === 'never' ? 'no text emails' : ''
  ].filter(Boolean)
  const line = parts.join(', ')
  return line ? line[0]!.toUpperCase() + line.slice(1) : ''
}

/** A stored row, or the defaults for anything it does not hold. */
export function designFrom(row: {
  style?: unknown
  photos?: unknown
  text_emails?: unknown
}): DesignPreferences {
  const pick = <T extends string>(list: readonly T[], value: unknown): T =>
    list.includes(value as T) ? (value as T) : list[0]!
  return {
    style: pick(designStyles, row.style),
    photos: pick(photoStyles, row.photos),
    textEmails: pick(textEmailChoices, row.text_emails)
  }
}
