import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { withoutFooter } from '@/features/brand-footer/render'
import type { CampaignPictureEdit } from './campaign-contract'
import { protectedCopy } from './campaign-sections'

/** A picture the owner sees in the email, from top to bottom. */
export type CampaignPicture = {
  /** Its place among the email's pictures; what an edit names. */
  position: number
  src: string
  alt: string
  /** Where a click on it leads. */
  link: string | null
  /** The words just above and just below it. */
  above: string
  below: string
}

const attr = (node: T.Element, name: string) =>
  node.attrs.find((a) => a.name === name)?.value ?? ''
const setAttr = (node: T.Element, name: string, value: string) => {
  const found = node.attrs.find((a) => a.name === name)
  if (found) found.value = value
  else node.attrs.push({ name, value })
}
const clean = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Every visible <img>, in reading order, with the words read on the way. */
function pictureNodes(root: T.ParentNode) {
  const found: {
    node: T.Element
    link: string | null
    above: string
    below: string
  }[] = []
  let above = ''
  const walk = (parent: T.ParentNode, link: string | null) => {
    for (const child of parent.childNodes) {
      if (child.nodeName === '#text' && 'value' in child) {
        const text = clean(child.value)
        if (!/[\p{L}\p{N}]/u.test(text)) continue
        above = text.slice(0, 120)
        for (const picture of found) picture.below ||= above
      } else if ('tagName' in child && !protectedCopy(child)) {
        if (child.tagName === 'img')
          found.push({ node: child, link, above, below: '' })
        else
          walk(
            child,
            child.tagName === 'a' ? attr(child, 'href') || null : link
          )
      }
    }
  }
  walk(root, null)
  return found
}

/** A spacer, a tracking dot or a small icon is no picture to talk about. */
const tiny = (node: T.Element) => {
  const width = Number.parseInt(attr(node, 'width'), 10)
  return width > 0 && width <= 40
}

/** The email's own pictures. The GROS footer comes last and is left out. */
export function campaignPictures(html: string): CampaignPicture[] {
  return pictureNodes(parse(withoutFooter(html))).flatMap(
    ({ node, link, above, below }, position) =>
      tiny(node) || !/^https:\/\//i.test(attr(node, 'src'))
        ? []
        : [
            {
              position,
              src: attr(node, 'src'),
              alt: clean(attr(node, 'alt')).slice(0, 160),
              link,
              above,
              below
            }
          ]
  )
}

/** Puts the owner's chosen pictures in place of the design's. */
export function replaceCampaignPictures(
  doc: T.Document,
  images: readonly CampaignPictureEdit[]
) {
  const nodes = pictureNodes(doc)
  for (const { position, to, alt } of images) {
    const node = nodes[position]?.node
    if (!node)
      throw new Error(
        'The selected picture changed. Reopen the draft to edit it.'
      )
    setAttr(node, 'src', to)
    setAttr(node, 'alt', alt)
    node.attrs = node.attrs.filter(({ name }) => name !== 'srcset')
    // Another photo has another shape: a fixed height would stretch it.
    const style = attr(node, 'style')
    if (!/object-fit\s*:/i.test(style)) {
      node.attrs = node.attrs.filter(({ name }) => name !== 'height')
      const rest = style
        .split(';')
        .filter((rule) => rule.trim() && !/^\s*height\s*:/i.test(rule))
        .join(';')
      setAttr(node, 'style', `${rest ? `${rest};` : ''}height:auto`)
    }
  }
}
