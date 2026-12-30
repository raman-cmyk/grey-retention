import {
  defaultTreeAdapter,
  parse,
  parseFragment,
  type DefaultTreeAdapterTypes as T
} from 'parse5'
import {
  campaignCopyText,
  type CampaignCopyEdit,
  type CampaignCopyField,
  type CampaignSection
} from './campaign-contract'

const anchorAttrs = ['data-gr-section', 'data-replica-section']
const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;'
      })[c]!
  )

function firstWords(node: T.Node): string {
  if ('value' in node && node.nodeName === '#text') return String(node.value)
  return 'childNodes' in node ? node.childNodes.map(firstWords).join(' ') : ''
}
function explicitSectionAnchors(node: T.ParentNode) {
  const rows: T.Element[] = []
  function walk(parent: T.ParentNode) {
    for (const element of parent.childNodes) {
      if (!('tagName' in element)) continue
      if (element.attrs.some((a) => anchorAttrs.includes(a.name))) {
        let row: T.Element = element
        while (
          row.tagName !== 'tr' &&
          row.parentNode &&
          'tagName' in row.parentNode &&
          row.parentNode.tagName !== 'body'
        )
          row = row.parentNode
        if (!rows.includes(row)) rows.push(row)
        continue
      }
      walk(element)
    }
  }
  walk(node)
  return rows.slice(0, 30)
}

export function campaignSectionLocations(html: string) {
  return sectionAnchors(parse(html)).map((row, position) => ({
    position,
    label:
      firstWords(row).replace(/\s+/g, ' ').trim().slice(0, 64) ||
      `Image section ${position + 1}`
  }))
}

const protectedCopyTags = new Set([
  'footer',
  'head',
  'noscript',
  'script',
  'style',
  'template'
])
const headingTags = new Set(['h1', 'h2', 'h3', 'h4', 'h5', 'h6'])
type CopyKind = CampaignCopyField['kind']

export function protectedCopy(element: T.Element) {
  return (
    protectedCopyTags.has(element.tagName) ||
    element.attrs.some(
      ({ name, value }) =>
        name === 'hidden' ||
        name === 'data-replica-preview' ||
        (name === 'style' && /(?:^|;)\s*display:\s*none\b/i.test(value))
    )
  )
}

function markedCopyElements(root: T.ParentNode) {
  const elements: T.Element[] = []
  const pending = [...root.childNodes].reverse()
  while (pending.length && elements.length < 80) {
    const node = pending.pop()!
    if (!('tagName' in node) || protectedCopy(node)) continue
    if (
      node.attrs.some(({ name, value }) => name === 'data-gros-copy' && value)
    )
      elements.push(node)
    else pending.push(...node.childNodes.slice().reverse())
  }
  return elements
}

function sectionAnchors(root: T.ParentNode) {
  const explicit = explicitSectionAnchors(root)
  if (explicit.length) return explicit

  // Claude marks approved copy instead of emitting the replica section tags.
  // A marked block gives us a stable placement only inside a table row or a
  // container where inserting a sibling section is valid HTML.
  const containers = new Set(['body', 'div', 'main', 'section', 'article'])
  const locations = new Set<T.Element>()
  for (const element of markedCopyElements(root)) {
    let node = element
    let block: T.Element | undefined
    while (node.parentNode && 'tagName' in node.parentNode) {
      if (node.tagName === 'tr') {
        locations.add(node)
        break
      }
      if (node.parentNode.tagName === 'body') {
        locations.add(block ?? node)
        break
      }
      if (!block && containers.has(node.parentNode.tagName)) block = node
      node = node.parentNode
    }
  }
  if (!locations.size)
    for (const block of layoutBlocks(root)) locations.add(block)
  return [...locations].slice(0, 30)
}

const layoutTags = new Set(
  'body div center main section article table tbody tr td'.split(' ')
)
const footerTags =
  /\{%\s*(?:unsubscribe|manage_preferences)|\{\{\s*organization\.full_address/
const holdsFooter = (node: T.Node): boolean =>
  footerTags.test(firstWords(node)) ||
  ('attrs' in node && node.attrs.some(({ value }) => footerTags.test(value))) ||
  ('childNodes' in node && node.childNodes.some(holdsFooter))
const rowGroups = new Set(['thead', 'tbody', 'tfoot'])

/** A design without any markers: the first level where its layout splits into
 * several blocks, up to the footer. */
function layoutBlocks(root: T.ParentNode): T.Element[] {
  let parent = root
  for (let depth = 0; depth < 40; depth++) {
    const visible = (node: T.ParentNode) =>
      node.childNodes.filter(
        (child): child is T.Element =>
          'tagName' in child && !protectedCopy(child) && child.tagName !== 'br'
      )
    // Rows are the places in a table, also when it groups them.
    let blocks = visible(parent).flatMap((node) =>
      rowGroups.has(node.tagName) ? visible(node) : [node]
    )
    const inRow = 'tagName' in parent && parent.tagName === 'tr'
    // Up to the footer. GROS adds its own as the last block, so what is left
    // may be one block that splits further inside.
    const footer = inRow ? -1 : blocks.findIndex(holdsFooter)
    if (footer > 0) blocks = blocks.slice(0, footer)
    if (!blocks.length) return []
    const only = blocks.length === 1 ? blocks[0]! : null
    // One row above the footer is one section already.
    if (footer > 0 && only?.tagName === 'tr') return [only]
    if (only && (only.tagName === 'html' || layoutTags.has(only.tagName))) {
      parent = only
      continue
    }
    // Side-by-side cells are one block: their row.
    return inRow ? [parent as T.Element] : blocks
  }
  return []
}

function copyNodes(doc: T.Document) {
  const fields: { node: T.TextNode; text: string; kind: CopyKind }[] = []
  function walk(parent: T.ParentNode, kind: CopyKind = 'Text') {
    for (const child of parent.childNodes) {
      if (fields.length === 80) return
      if (child.nodeName === '#text' && 'value' in child) {
        const copy = campaignCopyText.safeParse(child.value)
        if (copy.success && /[\p{L}\p{N}]/u.test(copy.data))
          fields.push({ node: child, text: copy.data, kind })
      } else if ('tagName' in child) {
        if (protectedCopy(child)) continue
        walk(
          child,
          child.tagName === 'a'
            ? 'Link text'
            : headingTags.has(child.tagName)
              ? 'Heading'
              : kind
        )
      }
    }
  }
  const sections = explicitSectionAnchors(doc)
  if (sections.length) sections.forEach((row) => walk(row))
  else
    for (const element of markedCopyElements(doc))
      walk(
        element,
        element.tagName === 'a'
          ? 'Link text'
          : headingTags.has(element.tagName)
            ? 'Heading'
            : 'Text'
      )
  return fields
}

export function campaignCopyFields(html: string): CampaignCopyField[] {
  return copyNodes(parse(html)).map(({ text, kind }, position) => ({
    text,
    kind,
    position
  }))
}

export function replaceCampaignCopy(doc: T.Document, copy: CampaignCopyEdit[]) {
  const fields = copyNodes(doc)
  const seen = new Set<number>()
  for (const { position, text } of copy) {
    const field = fields[position]
    if (!field || seen.has(position))
      throw new Error('The selected copy changed. Reopen the draft to edit it.')
    seen.add(position)
    field.node.value = field.node.value.replace(/\S[\s\S]*\S|\S/u, () => text)
  }
}

function sameBrandLink(value: string, site: URL) {
  const to = new URL(value)
  if (
    to.protocol !== 'https:' ||
    to.username ||
    to.password ||
    (to.port && to.port !== '443') ||
    to.hostname.replace(/^www\./, '') !== site.hostname.replace(/^www\./, '')
  )
    throw new Error('Section links must point to your brand website.')
  return to.href
}

export function addCampaignSections(
  doc: T.Document,
  sections: CampaignSection[],
  site: URL
) {
  const places = sectionAnchors(doc)
  const links: string[] = []
  const inserted = new Map<T.Element, T.Element>()
  for (const section of sections) {
    const anchor = places[section.after]
    if (!anchor?.parentNode || !('tagName' in anchor.parentNode))
      throw new Error('The selected section position is no longer available.')
    const link = section.link ? sameBrandLink(section.link, site) : null
    const textBlocks = section.body
      .split(/\n\s*\n/)
      .filter((text) => text.trim())
      .map((text) => escape(text).replace(/\n/g, '<br>'))
    const style =
      section.reviewLayout === 'cards'
        ? 'margin:10px 0;padding:14px;border:1px solid #ddd;font-size:16px;line-height:1.5'
        : 'margin:10px 0;font-size:16px;line-height:1.5'
    const paragraphs = textBlocks
      .map((text) => `<p style="${style}">${text}</p>`)
      .join('')
    const rating =
      section.rating == null
        ? ''
        : `<p style="margin:10px 0;font-size:18px;font-weight:bold">${section.rating} out of 5</p>`
    const image = section.image
      ? `<img src="${escape(section.image)}" alt="${escape(section.heading)}" width="552" style="display:block;width:100%;max-width:552px;height:auto">`
      : ''
    const button = link
      ? `<p style="margin:16px 0 0"><a href="${escape(link)}" style="display:inline-block;border:1px solid currentColor;padding:10px 16px;text-decoration:none;color:inherit">${escape(section.cta || 'Learn more')}</a></p>`
      : ''
    const body = `<h2 style="margin:0;font-size:22px;line-height:1.3">${escape(section.heading)}</h2>${image}${rating}${paragraphs}${button}`
    const markup =
      anchor.tagName === 'tr'
        ? `<tr data-gros-added-section><td style="padding:24px">${body}</td></tr>`
        : `<div data-gros-added-section style="padding:24px">${body}</div>`
    const fragment = parseFragment(anchor.parentNode, markup, {})
    const sectionNode = fragment.childNodes[0]
    if (!sectionNode || !('tagName' in sectionNode))
      throw new Error('This layout cannot accept a section there.')
    const parent = anchor.parentNode
    const after = inserted.get(anchor) ?? anchor
    const next = parent.childNodes[parent.childNodes.indexOf(after) + 1]
    defaultTreeAdapter.detachNode(sectionNode)
    if (next) defaultTreeAdapter.insertBefore(parent, sectionNode, next)
    else defaultTreeAdapter.appendChild(parent, sectionNode)
    inserted.set(anchor, sectionNode)
    if (link) links.push(link)
  }
  return links
}
