import type { DefaultTreeAdapterTypes as T } from 'parse5'

/**
 * New styles for elements of an email, written in place. The function that
 * comes back edits the whole email or one section of it in the same way, so a
 * section stays a part of its email. Parse with `sourceCodeLocationInfo`.
 */
export function styleEdits(
  html: string,
  styles: ReadonlyMap<T.Element, string>
) {
  const edits = new Map<number, { end: number; text: string }>()
  for (const [el, value] of styles) {
    const place = el.sourceCodeLocation
    const at = place?.attrs?.style
    const text = `style="${value.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`
    if (at) edits.set(at.startOffset, { end: at.endOffset, text })
    else if (place) {
      const after =
        (place.startTag ?? place).startOffset + 1 + el.tagName.length
      edits.set(after, { end: after, text: ` ${text}` })
    }
  }
  const all = [...edits].sort(([a], [b]) => b - a)
  return (part: string) => {
    const from = part === html ? 0 : html.indexOf(part)
    if (from < 0) return part
    let fixed = part
    for (const [start, { end, text }] of all)
      if (start >= from && end <= from + part.length)
        fixed = fixed.slice(0, start - from) + text + fixed.slice(end - from)
    return fixed
  }
}
