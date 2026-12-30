import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import type { CatalogProduct } from '@/features/assembly/inputs'

type LinkCatalog = {
  brand: { site: string; name?: string; logo?: string; logoOnDark?: string }
  products: readonly CatalogProduct[]
}

const attr = (node: T.Element, name: string) =>
  node.attrs.find((a) => a.name === name)?.value.trim() ?? ''
const words = (value: string) =>
  (
    value
      .toLowerCase()
      .normalize('NFKC')
      .match(/[\p{L}\p{N}]+/gu) ?? []
  ).map((word) => (word.length > 4 ? word.replace(/s$/, '') : word))
const phrase = (value: string) => words(value).join(' ')
const textOf = (root: T.ParentNode) => {
  const text: string[] = []
  const pending: T.ChildNode[] = [...root.childNodes].reverse()
  while (pending.length) {
    const node = pending.pop()!
    if (node.nodeName === '#text') text.push((node as T.TextNode).value)
    else if (
      'tagName' in node &&
      !['style', 'script', 'head'].includes(node.tagName)
    )
      pending.push(...node.childNodes.slice().reverse())
  }
  return text.join(' ').replace(/\s+/g, ' ').trim()
}

// A short CTA may say "Shop serum" instead of repeating its full title.
// Only a catalog-distinctive word is evidence; broad marketing words cannot
// select a product merely because one title happens to contain them.
const genericWords = new Set(
  'a an the and or with for in on of to from your our new everyday daily best natural organic pure original premium classic essential product collection shop buy view explore discover meet see learn more now get find choose care skin skincare'.split(
    ' '
  )
)

export function intendedProducts(text: string, catalog: LinkCatalog) {
  const label = ` ${phrase(text)} `
  const products = catalog.products.filter((p) => p.featurable)
  const exact = products.filter((p) => {
    const title = phrase(p.title)
    return title.length >= 3 && label.includes(` ${title} `)
  })
  if (exact.length)
    return exact.filter(
      (p) =>
        !exact.some(
          (other) =>
            other !== p &&
            phrase(other.title).includes(phrase(p.title)) &&
            phrase(other.title) !== phrase(p.title)
        )
    )
  const brandWords = new Set(words(catalog.brand.name ?? ''))
  const tokens = new Set(words(text))
  const distinct = products.filter((p) =>
    words(p.title).some(
      (word) =>
        word.length >= 4 &&
        !genericWords.has(word) &&
        !brandWords.has(word) &&
        tokens.has(word) &&
        products
          .filter((other) => words(other.title).includes(word))
          .every((other) => other.url === p.url)
    )
  )
  return new Set(distinct.map((p) => p.url)).size === 1 ? distinct : []
}

/**
 * Checks the destination's meaning against current catalog evidence, rather
 * than accepting any URL on the store's domain. Used after generation and
 * again after owner edits, so changing a URL cannot bypass product matching.
 * No network calls or model inference are required.
 */
export function replicaLinkIssues(
  html: string,
  catalog: LinkCatalog,
  approvedHtml?: string
) {
  const document = parse(html)
  const approvedLinks = new Map<string, Set<string>>()
  if (approvedHtml) {
    const pending = [...parse(approvedHtml).childNodes]
    while (pending.length) {
      const node = pending.pop()!
      if (!('tagName' in node)) continue
      if (node.tagName === 'a') {
        const url = attr(node, 'href')
        if (url) {
          const labels = approvedLinks.get(url) ?? new Set<string>()
          labels.add(textOf(node))
          approvedLinks.set(url, labels)
        }
      }
      pending.push(...node.childNodes)
    }
  }
  const issues = new Set<string>()
  const allowed = new Set([
    catalog.brand.site,
    ...catalog.products.filter((p) => p.featurable).map((p) => p.url)
  ])
  const images = new Map<string, CatalogProduct[]>()
  for (const product of catalog.products.filter((p) => p.featurable)) {
    const entries = images.get(product.image) ?? []
    entries.push(product)
    images.set(product.image, entries)
  }
  const logos = new Set([catalog.brand.logo, catalog.brand.logoOnDark])
  const stack: {
    node: T.ParentNode | T.ChildNode
    link: T.Element | null
    depth: number
  }[] = [{ node: document, link: null, depth: 0 }]
  while (stack.length) {
    const { node, link, depth } = stack.pop()!
    if (depth > 200) continue
    let parentLink = link
    if ('tagName' in node) {
      if (['head', 'style', 'script'].includes(node.tagName)) continue
      if (node.tagName === 'a') {
        parentLink = node
        const destination = attr(node, 'href')
        const label = textOf(node)
        const approvedLabels = approvedLinks.get(destination)
        if (!destination)
          issues.add(
            'Every email button and navigation link needs a real supplied destination; remove unavailable links instead of drawing dead buttons.'
          )
        else if (!approvedLabels && !allowed.has(destination))
          issues.add(
            'Every link must use an exact supplied brand or featurable product URL; do not invent collection or social destinations.'
          )
        if (
          !approvedLabels?.has(label) &&
          /^(?:ig|fb|tt|yt|instagram|facebook|tik\s?tok|you\s?tube|pinterest|twitter|x)$/i.test(
            label
          )
        )
          issues.add(
            'Remove social links when their real saved destinations are unavailable; a social icon must not lead to the store homepage.'
          )
        const intended = approvedLabels?.has(label)
          ? []
          : intendedProducts(label, catalog)
        if (
          destination &&
          intended.length &&
          new Set(intended.map((p) => p.url)).size === 1 &&
          destination !== intended[0]!.url &&
          (!approvedLabels ||
            destination.split('?')[0] !== intended[0]!.url.split('?')[0])
        )
          issues.add(
            `Link the ${intended[0]!.title} button to its matching catalog product page, not the homepage or another product.`
          )
      }
      if (node.tagName === 'img') {
        const source = attr(node, 'src')
        const products = images.get(source)
        // A catalog and logo may share a URL in incomplete upstream data.
        // Do not turn the site logo into a product CTA on that weak evidence.
        if (products?.length && !logos.has(source)) {
          const destination = parentLink ? attr(parentLink, 'href') : ''
          // A Claude design's links carry utm tags on the same product page.
          const same = (url: string) =>
            url === destination ||
            (!!approvedHtml &&
              url.split(/[?#]/)[0] === destination.split(/[?#]/)[0])
          if (!products.some((p) => same(p.url)))
            issues.add(
              'Every catalog product image must link directly to its matching product page.'
            )
        }
      }
    }
    if ('childNodes' in node)
      for (const child of node.childNodes)
        stack.push({ node: child, link: parentLink, depth: depth + 1 })
  }
  return [...issues]
}
