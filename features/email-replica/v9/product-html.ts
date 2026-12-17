import { parse, parseFragment, type DefaultTreeAdapterTypes as T } from 'parse5'
import { intendedProducts } from '../link-issues'
import type { V9Build, V9Review } from './contracts'
import type { V9Product } from './preflight'

export type V9Packshot = {
  node: string
  section: number
  url: string
  product: V9Product
  width: number
  height: number
}

const attr = (node: T.Element | null, name: string) =>
  node?.attrs.find((a) => a.name === name)?.value.trim() ?? ''
const normalize = (text: string) =>
  text.normalize('NFKC').replace(/\s+/g, ' ').trim()
const block = /^(?:h[1-6]|table|tr|td|div|p|li|br|hr)$/
const money =
  /(?:\p{Sc}\s*\d|\b(?:USD|AUD|CAD|NZD|GBP|EUR|JPY|INR|NPR|CHF|SEK|NOK|DKK|AED)\s*\d|\b\d+(?:[.,]\d+)*\s+(?:dollars?|pounds?|euros?|rupees?|USD|AUD|CAD|NZD|GBP|EUR|JPY|INR|NPR|CHF|SEK|NOK|DKK|AED)\b)/iu

function readable(node: T.ParentNode | T.ChildNode, skipPrice = false): string {
  if (node.nodeName === '#text') return (node as T.TextNode).value
  if (!('childNodes' in node)) return ''
  if ('tagName' in node) {
    if (skipPrice && attr(node, 'data-product-price')) return ' '
    if (node.tagName === 'img') return ` ${attr(node, 'alt')} `
    if (['head', 'style', 'script'].includes(node.tagName)) return ''
  }
  const content = node.childNodes
    .map((child) => readable(child, skipPrice))
    .join('')
  return 'tagName' in node && block.test(node.tagName)
    ? ` ${content} `
    : content
}

export function v9ProductHtmlIssues(
  html: string,
  build: Pick<V9Build, 'subject' | 'preview'>,
  products: readonly V9Product[],
  packshots: readonly V9Packshot[],
  brandName: string,
  omitPrices = false
) {
  const problems = new Set<string>()
  const expected = new Map(packshots.map((p) => [p.node, p]))
  const packshotUrls = new Set(packshots.map((p) => p.url))
  const counts = new Map<string, number>()
  const catalog = new Map(products.map((p) => [p.id, p]))
  const productLinks = new Set(products.map((p) => p.url))
  const linkCatalog = {
    brand: { name: brandName, site: '' },
    products: products.map((p) => ({
      ...p,
      title: p.name,
      image: p.photos[0],
      featurable: true
    }))
  }
  const walk = (
    node: T.ChildNode | T.ParentNode,
    link: T.Element | null,
    section: number,
    outlook = false
  ) => {
    if (node.nodeName === '#comment' && !outlook) {
      const conditional =
        /^\[if (?:gte mso \d+|mso)\]>([\s\S]*?)<!\[endif\]$/i.exec(
          (node as T.CommentNode).data
        )
      if (conditional) {
        const fragment = parseFragment(conditional[1]!)
        if (money.test(normalize(readable(fragment, !omitPrices))))
          problems.add(
            omitPrices
              ? `Section ${section} must omit prices in its Outlook fallback.`
              : `Section ${section} shows an unbound price in the Outlook fallback.`
          )
        walk(fragment, link, section, true)
      }
    }
    if ('tagName' in node) {
      section = Number(attr(node, 'data-replica-section')) || section
      const id = attr(node, 'data-product')
      const href = attr(node, 'href')
      if (href || node.tagName === 'a' || id) {
        if (node.tagName === 'a') link = node
        const label = normalize(readable(node))
        const intended = intendedProducts(label, linkCatalog)
        if (
          (id && (!catalog.has(id) || href !== catalog.get(id)?.url)) ||
          (!id && productLinks.has(href)) ||
          (intended.length === 1 && href !== intended[0]!.url)
        )
          problems.add(
            `Section ${section} has a product CTA without its exact catalog destination.`
          )
      }

      const priceId = attr(node, 'data-product-price')
      if (priceId) {
        const product = catalog.get(priceId)
        if (
          !product ||
          node.childNodes.length === 0 ||
          node.childNodes.some((child) => child.nodeName !== '#text') ||
          normalize(readable(node)) !== normalize(product.price) ||
          attr(link, 'data-product') !== priceId
        )
          problems.add(
            `Section ${section} has a price that differs from its product’s current catalog price.`
          )
      }

      const mapNode = attr(node, 'data-node')
      const packshot = expected.get(mapNode)
      const source = attr(node, 'src')
      const style = attr(node, 'style')
      if (packshot) {
        counts.set(mapNode, (counts.get(mapNode) ?? 0) + 1)
        if (
          node.tagName !== 'img' ||
          section !== packshot.section ||
          source !== packshot.url ||
          attr(link, 'href') !== packshot.product.url ||
          attr(link, 'data-product') !== packshot.product.id ||
          normalize(attr(node, 'alt')) !== normalize(packshot.product.name) ||
          Number(attr(node, 'width')) !== packshot.width ||
          Number(attr(node, 'height')) !== packshot.height ||
          /(?:object-fit\s*:\s*(?:cover|fill)|border-radius|overflow\s*:\s*hidden)/i.test(
            style
          )
        )
          problems.add(
            `Use the whole verified photo of ${packshot.product.name} in section ${packshot.section}, with its exact name and product link.`
          )
      } else if (packshotUrls.has(source)) {
        problems.add(
          `Section ${section} puts a verified product photo outside its assigned slot.`
        )
      }
      const background = attr(node, 'background')
      if (
        [...packshotUrls].some(
          (url) => style.includes(url) || background === url
        )
      )
        problems.add(
          `Section ${section} uses a product as an unlinked background. Keep its packaging in the linked image slot.`
        )
    }
    if ('childNodes' in node)
      for (const child of node.childNodes) walk(child, link, section, outlook)
  }
  const document = parse(html)
  walk(document, null, 0)
  for (const p of packshots)
    if (counts.get(p.node) !== 1)
      problems.add(
        `Section ${p.section} must show the assigned ${p.product.name} photo exactly once in slot ${p.node}.`
      )
  if (
    [build.subject, build.preview, readable(document, !omitPrices)].some(
      (value) => money.test(normalize(value))
    )
  )
    problems.add(
      omitPrices
        ? 'This campaign must omit prices, including verified catalog prices and reference price thresholds.'
        : 'Bind every displayed product price to its verified catalog item. Keep prices out of the subject, preview and image alt text.'
    )
  return [...problems]
}

export function v9ProductAuditIssues(
  build: V9Build,
  review: V9Review,
  products: readonly V9Product[]
) {
  const surfaces = new Map([
    ['subject', build.subject],
    ['preview', build.preview],
    ...build.sections.map(
      ({ ordinal, html }) =>
        [`section:${ordinal}`, readable(parseFragment(html))] as const
    )
  ])
  const catalog = new Map(products.map((product) => [product.id, product]))
  const audited = new Set<string>()
  const problems: string[] = []
  for (const { surface, claims, problems: findings } of review.product_audit) {
    const actual = surfaces.get(surface)
    if (actual === undefined || audited.has(surface)) {
      problems.push(
        'Product review must cover the subject, preview and each section once.'
      )
      continue
    }
    audited.add(surface)
    problems.push(...findings.map((finding) => `${surface}: ${finding}`))
    for (const claim of claims) {
      const item = catalog.get(claim.product_id)
      const allowed =
        item &&
        (claim.source === 'label' ? item.label_text : [item[claim.source]])
      if (
        !allowed?.includes(claim.evidence) ||
        !normalize(actual)
          .toLowerCase()
          .includes(normalize(claim.quote).toLowerCase())
      )
        problems.push(
          `${surface} cites unverified product evidence for “${claim.quote}”.`
        )
    }
  }
  if (audited.size !== surfaces.size)
    problems.push(
      'Product review is missing the subject, preview or a section.'
    )
  return [...new Set(problems)]
}

export function v9BakeHasText(html: string) {
  return Boolean(normalize(readable(parseFragment(html))))
}
