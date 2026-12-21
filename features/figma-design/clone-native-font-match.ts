import type { NativeTextSpec } from './clone-native-text'
import type { CloneNativeReadback } from './clone-native-readback'
import {
  availableCloneFont,
  type CloneFontInventory
} from './clone-font-inventory'
type Node = CloneNativeReadback[number]['nodes'][number]
/** Compare saved native styled glyphs with the measured C4 request; whitespace range merging is harmless. */
export function cloneNativeFontMatch(
  spec: NativeTextSpec,
  node: Node,
  fonts: CloneFontInventory
) {
  if (
    node.type !== 'TEXT' ||
    node.characters !== spec.text ||
    !node.fontRuns ||
    !node.visible ||
    node.opacity < 0.99 ||
    node.textDecoration !== (spec.textDecoration ?? 'NONE')
  )
    return false
  const expected = spec.runs.flatMap((r) =>
      [...r.text.replace(/\s/g, '')].map((char) => ({
        char,
        family: r.font.family,
        style: availableCloneFont(r.font, fonts)?.style,
        size: r.font.size,
        lineHeight: r.font.lineHeight,
        tracking: r.font.letterSpacing,
        colour: r.colour.toLowerCase()
      }))
    ),
    actual = node.fontRuns.flatMap((r) =>
      [...r.text.replace(/\s/g, '')].map((char) => ({
        char,
        family: r.family,
        style: r.style,
        size: r.size,
        lineHeight: r.lineHeight,
        tracking: r.tracking,
        colour: r.colour?.toLowerCase()
      }))
    )
  return (
    expected.length === actual.length &&
    expected.every((e, i) => {
      const a = actual[i]
      return (
        e.char === a.char &&
        e.family === a.family &&
        e.style === a.style &&
        Math.abs(e.size - a.size) < 0.01 &&
        a.lineHeight !== null &&
        Math.abs(e.lineHeight - a.lineHeight) < 0.01 &&
        a.tracking !== null &&
        Math.abs(e.tracking - a.tracking) < 0.01 &&
        e.colour === a.colour
      )
    })
  )
}
