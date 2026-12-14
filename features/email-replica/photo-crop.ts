import { parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { DesignPhoto } from '@/features/photo-tags/tags'

/**
 * PHOTO-TAG-001: a photo with words or badges on it, or one GROS has not
 * looked at yet, must be shown whole. This finds where the designer cropped
 * one anyway: a circle or rounded mask (on the picture or a box around it),
 * cover-fit, or a fixed box of another shape. Code, not a model, so it is
 * free and always runs.
 */

type Style = Map<string, string>

function styleOf(el: T.Element): Style {
  const style = el.attrs.find((a) => a.name === 'style')?.value ?? ''
  const out: Style = new Map()
  for (const part of style.split(';')) {
    const at = part.indexOf(':')
    if (at < 1) continue
    out.set(
      part.slice(0, at).trim().toLowerCase(),
      part
        .slice(at + 1)
        .trim()
        .toLowerCase()
    )
  }
  return out
}

const px = (value: string | undefined) => {
  const m = value?.match(/^(\d+(?:\.\d+)?)(px)?$/)
  return m ? Number(m[1]) : null
}

function size(el: T.Element, style: Style, name: 'width' | 'height') {
  return px(style.get(name)) ?? px(el.attrs.find((a) => a.name === name)?.value)
}

/** A mask that cuts the corners off: a circle or a heavily rounded box. */
function rounds(style: Style, width: number | null) {
  const radius = style.get('border-radius')
  if (!radius) return false
  const pct = radius.match(/^(\d+(?:\.\d+)?)%/)
  if (pct) return Number(pct[1]) >= 20
  const value = px(radius.split(/\s+/)[0])
  if (value === null) return false
  return value >= 40 || (!!width && value >= width * 0.2)
}

export type CropFinding = {
  photo: DesignPhoto
  how: 'circle' | 'cover' | 'box'
}

/** Every crop of a photo that must be shown whole, in one section. */
export function photoCrops(
  html: string,
  photos: readonly DesignPhoto[]
): CropFinding[] {
  const byUrl = new Map(photos.map((p) => [p.url, p]))
  const found: CropFinding[] = []
  const walk = (node: T.ParentNode | T.ChildNode, masks: boolean[]) => {
    if (!('tagName' in node)) {
      if ('childNodes' in node)
        for (const child of node.childNodes) walk(child, masks)
      return
    }
    const el = node as T.Element
    const style = styleOf(el)
    const width = size(el, style, 'width')
    if (el.tagName === 'img') {
      const src = el.attrs.find((a) => a.name === 'src')?.value ?? ''
      const photo = byUrl.get(src)
      if (photo && photo.crop === 'whole') {
        // height:auto (or width:auto) in the style keeps the photo's shape,
        // whatever the width and height attributes say.
        const auto =
          style.get('height') === 'auto' || style.get('width') === 'auto'
        const height = auto ? null : size(el, style, 'height')
        const fit = style.get('object-fit')
        const masked = rounds(style, width) || masks.slice(-3).some(Boolean)
        const box =
          !!width &&
          !!height &&
          fit !== 'contain' &&
          (photo.aspect === null ||
            Math.abs(width / height - photo.aspect) / photo.aspect > 0.12)
        if (masked) found.push({ photo, how: 'circle' })
        else if (fit === 'cover') found.push({ photo, how: 'cover' })
        else if (box) found.push({ photo, how: 'box' })
      }
      return
    }
    const masking =
      rounds(style, width) && /hidden|clip/.test(style.get('overflow') ?? '')
    for (const child of el.childNodes) walk(child, [...masks, masking])
  }
  walk(parseFragment(html), [])
  return found
}

const why = (photo: DesignPhoto) =>
  photo.kind === 'not_checked'
    ? 'has not been checked yet'
    : photo.text !== 'none'
      ? 'has words or badges on it'
      : 'would lose part of the picture if cropped'

const howWords: Record<CropFinding['how'], string> = {
  circle: 'in a circle or rounded mask',
  cover: 'with a cover crop',
  box: 'in a box of another shape'
}

/** The findings as repair instructions for one section. */
export function photoCropIssues(
  html: string,
  photos: readonly DesignPhoto[],
  ordinal: number
): string[] {
  return photoCrops(html, photos).map(
    ({ photo, how }) =>
      `Section ${ordinal}: Photo ${photo.id} ${why(photo)} but is shown ${howWords[how]}. Show it whole at its own shape (object-fit contain, no circle), or use a photo marked crop "any" or a cut-out there.`
  )
}
