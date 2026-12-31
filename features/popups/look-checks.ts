import type { CompiledTemplate } from './compile'
import type { PopupContent } from './content'
import { contrast } from './contrast'
import { withPhoto } from './photo-pick'
import type { FontFace } from './render'
import {
  colorSlots,
  type ColorSlot,
  type FontSlot,
  type SlotValues
} from './slots'

/** POP-EDIT-001: what the Look part of the editor changes. Pure, for tests. */

/** The popup's picture, or the other one beside the phone number. */
export type PicturePlace = 'image' | 'phoneImage'

/** Puts a picture the owner chose into the popup; '' takes it away. */
export function choosePicture(
  content: PopupContent,
  photos: readonly { url: string; focus?: { x: number; y: number } | null }[],
  place: PicturePlace,
  url: string
): PopupContent {
  if (place === 'phoneImage') {
    const next = { ...content }
    delete next.phoneImage
    return url && url !== content.values.image
      ? { ...next, phoneImage: { url } }
      : next
  }
  if (url)
    // A crop goes around the subject the check found; a pasted link has none.
    return withPhoto(
      content,
      {
        url,
        checked: true,
        focus: photos.find((p) => p.url === url)?.focus ?? null
      },
      'owner'
    )
  const next: PopupContent = {
    ...content,
    values: { ...content.values, image: '' },
    sources: { ...content.sources, image: 'owner' }
  }
  delete next.imageFocus
  delete next.imageUnchecked
  return next
}

export type FontChoice = { family: string; faces: FontFace[] }

/** The brand's fonts, and the ones this popup was saved with. */
export function fontChoices(
  fonts: readonly FontChoice[],
  saved: PopupContent
): FontChoice[] {
  const out = [...fonts]
  for (const family of [saved.values.headingFont, saved.values.bodyFont])
    if (family && !out.some((f) => f.family === family))
      out.push({
        family,
        faces: saved.fontFaces.filter((f) => f.family === family)
      })
  return out
}

/** A new heading or body font, with only the files the popup then uses. */
export function chooseFont(
  content: PopupContent,
  choices: readonly FontChoice[],
  slot: FontSlot,
  family: string
): PopupContent {
  const values = { ...content.values, [slot]: family }
  const used = [...new Set([values.headingFont, values.bodyFont])]
  return {
    ...content,
    values,
    sources: { ...content.sources, [slot]: 'owner' },
    fontFaces: used.flatMap((f) => {
      const now = content.fontFaces.filter((face) => face.family === f)
      return now.length
        ? now
        : (choices.find((c) => c.family === f)?.faces.slice(0, 2) ?? [])
    })
  }
}

/** The colours this style really draws with. */
export function usedColors(template: CompiledTemplate): ColorSlot[] {
  // The split layout writes everything in the text colour.
  const muted =
    template.layout !== 'split' ||
    /--gp-muted/.test(template.css + template.html)
  return colorSlots.filter((slot) => slot !== 'muted' || muted)
}

/** Normal text needs this much contrast to be easy to read (WCAG AA). */
const readable = 4.5
const best = (on: string) =>
  contrast('#ffffff', on) >= contrast('#111111', on) ? '#ffffff' : '#111111'

/** Text colours that are hard to read, with one that is not. */
export function colorFixes(
  values: SlotValues,
  slots: readonly ColorSlot[]
): Partial<Record<ColorSlot, string>> {
  const out: Partial<Record<ColorSlot, string>> = {}
  const check = (slot: ColorSlot, on: string, soft: string[] = []) => {
    if (!slots.includes(slot) || contrast(values[slot], on) >= readable) return
    out[slot] = soft.find((c) => contrast(c, on) >= readable) ?? best(on)
  }
  check('onPrimary', values.primary)
  check('text', values.surface)
  check('muted', values.surface, ['#5c5c5c', '#c8c8c8'])
  return out
}
