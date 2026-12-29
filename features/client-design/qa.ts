import { ownLinksIn } from '@/features/letter/own-links'
import { moneyIn } from '@/features/email-build/inspect'
import { ownDiscountRules } from './copy'
import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { klaviyoUtilityTag } from '@/features/blocks/klaviyo-tags'
import { hardProblems } from '@/features/email-build/hard-checks'
import { checkCopy, factRules } from '@/features/copy-qa/check'
import { drawnText } from '@/features/email-build/drawn-text'
import { replicaCssProperty } from '@/features/email-replica/compile'
import type { Store } from '@/features/email-build/ports'
import { isFlowFontStyle } from './flow-fonts'
import {
  locateDesignIssue,
  type DesignIssue,
  type DesignSubmission
} from './contracts'

const safeElements = new Set(
  'html head title meta body span div table thead tbody tfoot tr th td p a img br hr b strong i em small ul ol li s sup sub h1 h2 h3 h4 h5 h6'.split(
    ' '
  )
)
const safeAttribute =
  /^(?:alt|href|src|lang|name|content|charset|style|title|height|width|align|valign|cellspacing|cellpadding|role|border|colspan|rowspan|bgcolor|class|data-[a-z0-9-]+)$/
const safeStyles =
  /^(?:background(?:-color|-image|-size|-position|-repeat)?|box-shadow|mso-line-height-rule)$/
const utilityLink = klaviyoUtilityTag
const footerTag = /^\{\{\s*organization\.(?:name|full_address)\s*\}\}$/
/** Outlook draws what is inside its conditional comments. */
const drawnComment = /\b(?:src|href|background)\s*=|url\s*\(/i
const unsafeCss = /(?:expression|image-set|var)\s*\(|[\\{}<>@]/i

/** Every picture and link in an email, or null when it holds markup, styles
 * or template tags that GROS designs may not use. Without those, `<img src>`,
 * an inline `background-image` and `<a href>` are the only places an address
 * can sit. Read from the parsed email, as a mail app reads it. Only a flow
 * email may hold the font files GROS adds (`flowFonts`). */
export function emailAddresses(html: string, flowFonts = false) {
  const images = new Set<string>(),
    links = new Set<string>()
  if (
    [...html.matchAll(/\{[%{][\s\S]*?[%}]\}/g)].some(
      ([tag]) => !utilityLink.test(tag) && !footerTag.test(tag)
    )
  )
    return null
  const stack: T.ChildNode[] = [...parse(html).childNodes]
  while (stack.length) {
    const node = stack.pop()!
    if (
      node.nodeName === '#comment' &&
      drawnComment.test((node as T.CommentNode).data)
    )
      return null
    if (!('tagName' in node)) continue
    if (flowFonts && isFlowFontStyle(node)) continue
    if (!safeElements.has(node.tagName)) return null
    for (const { name, value } of node.attrs) {
      if (!safeAttribute.test(name)) return null
      if (name === 'src') images.add(value)
      if (name === 'href' && !utilityLink.test(value)) links.add(value)
      if (name !== 'style') continue
      if (unsafeCss.test(value)) return null
      for (const part of value.split(';')) {
        if (!/url\s*\(/i.test(part)) continue
        const image = part.match(
          /^\s*background-image\s*:\s*url\(\s*(["']?)(https:\/\/[^"'()\s]+)\1\s*\)\s*$/i
        )?.[2]
        if (!image) return null
        images.add(image)
      }
    }
    stack.push(...node.childNodes)
  }
  return { images: [...images], links: [...links] }
}
const storeHost = (host: string) => host.toLowerCase().replace(/^www\./, '')
const url = (raw: string) => {
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port
      ? parsed
      : null
  } catch {
    return null
  }
}

const productDestination = (raw: string) => {
  const parsed = url(raw.replaceAll('&amp;', '&'))
  return parsed
    ? `${storeHost(parsed.hostname)}${parsed.pathname.replace(/\/+$/, '')}`
    : null
}

export type ApprovedAsset = {
  url: string
  id: string
  role: string
  product_id: string | null
  verified_product?: boolean
}
export type DesignQaContext = {
  store: { brand: Pick<Store['brand'], 'site' | 'name'>; facts: Store['facts'] }
  products: Store['products']
  assets: ApprovedAsset[]
  sendAt: string
  offer: { code: string; percent: number; expiresAt: string | null } | null
  omitPrices?: boolean
  /** A flow email: facts need no approval (FLOW-OFFER-001). */
  factsOpen?: boolean
  /** GROS-ASK-005: his own words, for an email about no product. */
  ownerMessage?: string
  /** The most he allows, for a discount he words himself. */
  maxDiscountPercent?: number
  /**
   * Which of `products` the email must show: every one (not set), at least
   * one, or none. A flow email about the brand may do without (FLOW-109).
   */
  showProducts?: 'some' | 'none'
  requireProductPlacements?: boolean
  requireBrandLogo?: boolean
  brandLogoIds?: string[]
  socialLinks?: string[]
}

export function checkClientDesign(
  draft: DesignSubmission,
  context: DesignQaContext
) {
  const issues: DesignIssue[] = []
  const add = (
    check: string,
    message: string,
    evidence: Pick<DesignIssue, 'where' | 'found' | 'allowed'> = {}
  ) => {
    const issue = locateDesignIssue({ check, message, ...evidence })
    if (
      issues.length < 40 &&
      !issues.some(
        (item) =>
          item.check === check &&
          item.message === message &&
          item.where === issue.where &&
          item.found === issue.found
      )
    )
      issues.push(issue)
  }
  const { html } = draft
  const ranges = draft.sections.flatMap((section) => {
    const start = html.indexOf(section.html)
    return start < 0
      ? []
      : [{ id: section.id, start, end: start + section.html.length }]
  })
  const sectionAt = (offset: number) =>
    ranges.find(({ start, end }) => start <= offset && offset < end)?.id ??
    'full_html'
  const { store, products, assets, offer } = context
  const own = url(store.brand.site)
  // His own pages (a sign-up, a map) may be on another site than the store.
  const ownLinks = new Set(ownLinksIn(context.ownerMessage))
  const ownMoney = new Set(moneyIn(context.ownerMessage ?? ''))
  const socialLinks = new Set(
    context.socialLinks?.map((link) => url(link)?.href)
  )
  const assetByUrl = new Map(assets.map((asset) => [asset.url, asset]))
  const usedAssets = new Set<string>(),
    productsShown = new Set<string>(),
    links = new Set<string>()
  const artworkSections = new Set<string>()
  const productsBySection = new Map<string, Set<string>>()
  let hasBrandLogo = false
  const recordAsset = (address: string, background: boolean, where: string) => {
    const asset = assetByUrl.get(address)
    if (
      !asset ||
      !draft.asset_ids.includes(asset.id) ||
      (background && asset.verified_product)
    ) {
      add(
        'images',
        'Use registered, listed GROS images. Decorative backgrounds may not replace a catalog product image.',
        { where, found: address || 'Missing image URL' }
      )
      return null
    }
    usedAssets.add(asset.id)
    if (!context.brandLogoIds?.includes(asset.id)) artworkSections.add(where)
    return asset
  }
  if (Buffer.byteLength(html) > 100000)
    add('size', 'Keep the HTML under 100 KB.')
  if (!own) add('links', 'The store domain is unavailable.')
  if (
    new Set(draft.sections.map((section) => section.id)).size !==
      draft.sections.length ||
    draft.sections.some((section) => !html.includes(section.html))
  )
    add(
      'sections',
      'Use unique section IDs and include each submitted section in the full HTML.'
    )
  if (
    new Set(draft.asset_ids).size !== draft.asset_ids.length ||
    draft.asset_ids.some((id) => !assets.some((asset) => asset.id === id))
  )
    add('images', 'List only distinct images registered to this job.')
  for (const [template, offset] of [
    ...html.matchAll(/\{[%{][\s\S]*?[%}]\}/g)
  ].map((m) => [m[0], m.index] as const))
    if (!utilityLink.test(template) && !footerTag.test(template))
      add('markup', 'Use only approved Klaviyo footer tags.', {
        where: sectionAt(offset),
        found: template,
        allowed:
          'Use an organization field or the unsubscribe, manage_preferences or web_view tag listed in the playbook.'
      })
  const stack = [...parse(html, { sourceCodeLocationInfo: true }).childNodes]
  while (stack.length) {
    const node = stack.pop()!
    if (node.nodeName === '#comment') {
      const comment = node as T.CommentNode
      if (drawnComment.test(comment.data))
        add('markup', 'Remove links and images from HTML comments.', {
          where: sectionAt(comment.sourceCodeLocation?.startOffset ?? -1),
          found: comment.data.slice(0, 280),
          allowed: 'Use the same link or image in the visible HTML only.'
        })
      continue
    }
    if (!('tagName' in node)) continue
    const el = node as T.Element
    const location = el.sourceCodeLocation
    const where = sectionAt(location?.startOffset ?? -1)
    const element = location
      ? html
          .slice(
            location.startOffset,
            location.startTag?.endOffset ?? location.endOffset
          )
          .slice(0, 280)
      : `<${el.tagName}>`
    if (!safeElements.has(el.tagName))
      add('markup', 'Remove unsupported HTML elements.', {
        where,
        found: element,
        allowed:
          'Use a presentation table, div, span, paragraph or other email-safe element.'
      })
    for (const attr of el.attrs) {
      if (!safeAttribute.test(attr.name))
        add('markup', 'Remove active or unsupported HTML attributes.', {
          where,
          found: `<${el.tagName}> ${attr.name}=${JSON.stringify(attr.value.slice(0, 280))}`,
          allowed:
            attr.name === 'background'
              ? 'Use inline background-image with a registered artwork URL.'
              : 'Use static inline styles and standard email attributes.'
        })
      if (attr.name === 'style') {
        if (unsafeCss.test(attr.value))
          add(
            'markup',
            'Use static inline CSS and registered image elements.',
            { where, found: attr.value.slice(0, 280) }
          )
        for (const part of attr.value.split(';').filter((s) => s.trim())) {
          const key = part.split(':')[0]?.trim().toLowerCase() ?? ''
          if (!replicaCssProperty.test(key) && !safeStyles.test(key))
            add('markup', 'Use only email-compatible inline CSS properties.', {
              where,
              found: part.trim()
            })
          if (/url\s*\(/i.test(part)) {
            const address = part
              .slice(part.indexOf(':') + 1)
              .trim()
              .match(/^url\(\s*(["']?)(https:\/\/[^"'()\s]+)\1\s*\)$/i)?.[2]
            if (key === 'background-image' && address)
              recordAsset(address, true, where)
            else
              add(
                'markup',
                'Use background-image with one registered GROS artwork URL.',
                {
                  where,
                  found: part.trim(),
                  allowed: 'background-image:url(registered GROS asset URL)'
                }
              )
          }
        }
      }
    }
    const attr = (key: string) =>
      el.attrs.find((item) => item.name === key)?.value
    if (el.tagName === 'a') {
      const href = attr('href') ?? ''
      if (!utilityLink.test(href)) {
        const target = url(href)
        if (target && ownLinks.has(target.href)) {
          links.add(target.href)
          stack.push(...el.childNodes)
          continue
        }
        if (target && socialLinks.has(target.href)) {
          stack.push(...el.childNodes)
          continue
        }
        if (
          !target ||
          !own ||
          storeHost(target.hostname) !== storeHost(own.hostname)
        )
          add(
            'links',
            'Every shopping link must use the store’s HTTPS domain.',
            {
              where,
              found: href || element,
              allowed: own
                ? `A tracked HTTPS link on ${own.hostname}.`
                : 'A tracked HTTPS link to the connected store.'
            }
          )
        else {
          links.add(target.href)
          if (
            !['utm_source', 'utm_medium', 'utm_campaign'].every((key) =>
              target.searchParams.get(key)?.trim()
            )
          )
            add(
              'links',
              'Add utm_source, utm_medium and utm_campaign to every shopping link.',
              {
                where,
                found: href,
                allowed:
                  'An HTTPS store link with utm_source, utm_medium and utm_campaign.'
              }
            )
        }
      }
    }
    if (el.tagName === 'img') {
      const asset = recordAsset(attr('src') ?? '', false, where)
      if (asset) {
        if (asset.verified_product && asset.product_id) {
          productsShown.add(asset.product_id)
          const placed = productsBySection.get(where) ?? new Set<string>()
          placed.add(asset.product_id)
          productsBySection.set(where, placed)
        }
        if (context.brandLogoIds?.includes(asset.id)) hasBrandLogo = true
        if (!attr('alt')?.trim())
          add('images', 'Write descriptive alt text for every image.', {
            where,
            found: element,
            allowed: 'alt describing the product or image content'
          })
      }
    }
    stack.push(...el.childNodes)
  }
  if (draft.asset_ids.some((id) => !usedAssets.has(id)))
    add('images', 'Remove unused asset IDs.')
  if (context.requireBrandLogo && !hasBrandLogo)
    add(
      'brand',
      'Use the saved brand logo from the hosted logo choices in the header.'
    )
  if (context.showProducts === 'some' && !productsShown.size)
    add(
      'products',
      'Show at least one of the products from get_job with its verified catalog image.'
    )
  if (!context.showProducts && products.some((p) => !productsShown.has(p.id)))
    add(
      'products',
      'Show the verified catalog image for each featured product.'
    )
  const productsLinkedFrom = (
    section: DesignSubmission['sections'][number]
  ) => {
    const hrefs = [
      ...section.html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)
    ].map(([, href]) => href!)
    if (section.link) hrefs.push(section.link)
    const destinations = new Set(hrefs.map(productDestination))
    return products.filter((product) => {
      const destination = productDestination(product.url)
      return destination !== null && destinations.has(destination)
    })
  }
  if (context.requireProductPlacements)
    for (const section of draft.sections) {
      const direct = section.link ? productDestination(section.link) : null
      const featured =
        section.kind === 'image'
          ? productsLinkedFrom(section)
          : section.kind === 'live_text' &&
              direct &&
              artworkSections.has(section.id)
            ? products.filter(
                (product) => productDestination(product.url) === direct
              )
            : []
      for (const product of featured)
        if (!productsBySection.get(section.id)?.has(product.id))
          add('products', `Show ${product.title} in this artwork section.`, {
            where: section.id,
            found: 'No verified image of the linked product in this section.',
            allowed:
              'Include a registered image of this product with verified catalog provenance.'
          })
    }
  const copyBlocks = draft.sections.map((s) => ({
    id: s.id,
    text: drawnText(s.html)
  }))
  const outside = drawnText(
    draft.sections.reduce(
      (left, section) => left.replace(section.html, ''),
      html
    )
  )
  const labelledMoney =
    /(?:[$€£]\s*\d[\d,]*(?:\.\d+)?|\bUSD\s*\d[\d,]*(?:\.\d+)?|\b\d[\d,]*(?:\.\d+)?\s*USD\b)/gi
  const priceValue = (value: string) =>
    Number(value.replace(/USD|[$€£,\s]/gi, ''))
  const priceText = (text: string) => {
    const labelled = [...text.matchAll(labelledMoney)].map(([price]) => price)
    const bare =
      text
        .replace(labelledMoney, ' ')
        .match(
          /(?<![\w.])\d[\d,]*\.\d{2,}(?![\w.%]|\s*(?:g|ml|oz|kg|l|stars)\b)/gi
        ) ?? []
    // An entry price he names belongs to no product.
    return [...labelled, ...bare].filter((p) => !ownMoney.has(priceValue(p)))
  }
  if (
    [draft.subject, draft.preview_text].some((text) => priceText(text).length)
  )
    add('prices', 'Keep prices with their matching product inside the email.')
  if (priceText(outside).length)
    add('prices', 'Keep each price inside its submitted product section.')
  for (const [index, section] of draft.sections.entries()) {
    const prices = priceText(copyBlocks[index]!.text)
    if (!prices.length) continue
    const matched = productsLinkedFrom(section)
    const product = matched.length === 1 ? matched[0]! : null
    for (const amount of prices) {
      const found = priceValue(amount)
      const allowed = product
        ? [product.price, ...(product.compareAt ? [product.compareAt] : [])]
        : []
      const reason = context.omitPrices
        ? 'this draft is price-free'
        : !product
          ? matched.length > 1
            ? 'the section links to more than one catalog product'
            : 'the section has no matching catalog product link'
          : !allowed.some((price) => priceValue(price) === found)
            ? `the catalog lists ${allowed.join(' and ')}`
            : null
      if (reason)
        add(
          'prices',
          `Section ${section.id}: price ${amount}, product ${product?.title ?? (matched.map((p) => p.title).join(', ') || 'unmatched')}. Rejected because ${reason}.`,
          {
            where: section.id,
            found: amount,
            allowed:
              allowed.join(' or ') ||
              'One linked catalog product and its current or compare-at price.'
          }
        )
    }
  }
  copyBlocks.push({ id: 'outside-sections', text: outside })
  const numericClaim =
    /(?:\b\d[\d,.]*\+?\s+(?:(?:happy|verified|five-star)\s+)?(?:customers|reviews|ratings|orders|sold)\b|\b\d(?:\.\d+)?\s*(?:\/\s*5|stars)\b)/gi
  for (const block of [
    draft.subject,
    draft.preview_text,
    ...copyBlocks.map((item) => item.text)
  ])
    for (const [phrase] of block.matchAll(numericClaim))
      if (
        !context.factsOpen &&
        !context.ownerMessage?.toLowerCase().includes(phrase.toLowerCase()) &&
        !store.facts.approvedClaims.some(
          (claim) =>
            claim.toLowerCase().includes(phrase.toLowerCase()) &&
            block.toLowerCase().includes(claim.toLowerCase())
        )
      )
        add('claims', 'Remove the unapproved review, order or customer count.')
  for (const failure of checkCopy({
    draft: {
      subject: draft.subject,
      preview: draft.preview_text,
      blocks: copyBlocks
    },
    facts: store.facts,
    productNames: products.map((product) => product.title),
    codes: offer ? [offer] : [],
    ...ownDiscountRules(context),
    sendAt: context.sendAt
  }).failures.filter(({ rule }) => !(context.factsOpen && factRules.has(rule))))
    add('claims', failure.reason, {
      where:
        failure.field.startsWith('block:') &&
        failure.field !== 'block:outside-sections'
          ? failure.field.slice(6)
          : 'full_html',
      found: failure.excerpt
    })
  for (const problem of hardProblems(html, {
    maxDiscountPercent: ownDiscountRules(context).maxDiscountPercent,
    known: [...products.map((p) => p.title), ...store.facts.approvedClaims],
    brandName: store.brand.name,
    storeHosts: own ? [storeHost(own.hostname)] : [],
    subject: draft.subject,
    preheader: draft.preview_text
  }))
    if (!(
      problem.check === 'links' &&
      /not a safe https link/.test(problem.problem) &&
      issues.some(
        (issue) => issue.check === 'links' && issue.found !== issue.message
      )
    ))
      add(problem.check, problem.problem)
  return { issues, links: [...links] }
}
