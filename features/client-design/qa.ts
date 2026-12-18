import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { hardProblems } from '@/features/email-build/hard-checks'
import { checkCopy } from '@/features/copy-qa/check'
import { drawnText } from '@/features/email-build/drawn-text'
import { replicaCssProperty } from '@/features/email-replica/compile'
import type { Store } from '@/features/email-build/ports'
import type { DesignIssue, DesignSubmission } from './contracts'

const safeElements = new Set(
  'html head title meta body span div table thead tbody tfoot tr th td p a img br hr b strong i em small ul ol li s sup sub h1 h2 h3 h4 h5 h6'.split(
    ' '
  )
)
const safeAttribute =
  /^(?:alt|href|src|lang|name|content|charset|style|title|height|width|align|valign|cellspacing|cellpadding|role|border|colspan|rowspan|bgcolor|class|data-[a-z0-9-]+)$/
const safeStyles =
  /^(?:background(?:-color|-image|-size|-position|-repeat)?|box-shadow|mso-line-height-rule)$/
const utilityLink = /^\{%\s*(?:unsubscribe|manage_preferences|web_view)\s*%\}$/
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

export type ApprovedAsset = {
  url: string
  id: string
  role: string
  product_id: string | null
}
export type DesignQaContext = {
  store: { brand: Pick<Store['brand'], 'site' | 'name'>; facts: Store['facts'] }
  products: Store['products']
  assets: ApprovedAsset[]
  sendAt: string
  offer: { code: string; percent: number; expiresAt: string | null } | null
  omitPrices?: boolean
  requireBrandLogo?: boolean
  brandLogoIds?: string[]
}

export function checkClientDesign(
  draft: DesignSubmission,
  context: DesignQaContext
) {
  const issues: DesignIssue[] = []
  const add = (check: string, message: string) => {
    if (
      issues.length < 40 &&
      !issues.some((item) => item.check === check && item.message === message)
    )
      issues.push({ check, message })
  }
  const { html } = draft
  const { store, products, assets, offer } = context
  const own = url(store.brand.site)
  const assetByUrl = new Map(assets.map((asset) => [asset.url, asset]))
  const usedAssets = new Set<string>(),
    productsShown = new Set<string>(),
    links = new Set<string>()
  let hasBrandLogo = false
  const recordAsset = (address: string, background: boolean) => {
    const asset = assetByUrl.get(address)
    if (
      !asset ||
      !draft.asset_ids.includes(asset.id) ||
      (background && asset.role === 'catalog')
    ) {
      add(
        'images',
        'Use registered, listed GROS images. Decorative backgrounds may not replace a catalog product image.'
      )
      return null
    }
    usedAssets.add(asset.id)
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
  for (const template of html.match(/\{[%{][\s\S]*?[%}]\}/g) ?? [])
    if (
      !utilityLink.test(template) &&
      !/^\{\{\s*organization\.(?:name|full_address)\s*\}\}$/.test(template)
    )
      add('markup', 'Use only approved Klaviyo footer tags.')
  const stack = [...parse(html).childNodes]
  while (stack.length) {
    const node = stack.pop()!
    if (!('tagName' in node)) continue
    const el = node as T.Element
    if (!safeElements.has(el.tagName))
      add('markup', 'Remove unsupported HTML elements.')
    for (const attr of el.attrs) {
      if (!safeAttribute.test(attr.name))
        add('markup', 'Remove active or unsupported HTML attributes.')
      if (attr.name === 'style') {
        if (/(?:expression|image-set|var)\s*\(|[\\{}<>@]/i.test(attr.value))
          add('markup', 'Use static inline CSS and registered image elements.')
        for (const part of attr.value.split(';').filter((s) => s.trim())) {
          const key = part.split(':')[0]?.trim().toLowerCase() ?? ''
          if (!replicaCssProperty.test(key) && !safeStyles.test(key))
            add('markup', 'Use only email-compatible inline CSS properties.')
          if (/url\s*\(/i.test(part)) {
            const address = part
              .slice(part.indexOf(':') + 1)
              .trim()
              .match(/^url\(\s*(["']?)(https:\/\/[^"'()\s]+)\1\s*\)$/i)?.[2]
            if (key === 'background-image' && address)
              recordAsset(address, true)
            else
              add(
                'markup',
                'Use background-image with one registered GROS artwork URL.'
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
        if (
          !target ||
          !own ||
          storeHost(target.hostname) !== storeHost(own.hostname)
        )
          add('links', 'Every shopping link must use the store’s HTTPS domain.')
        else {
          links.add(target.href)
          if (
            !['utm_source', 'utm_medium', 'utm_campaign'].every((key) =>
              target.searchParams.get(key)?.trim()
            )
          )
            add(
              'links',
              'Add utm_source, utm_medium and utm_campaign to every shopping link.'
            )
        }
      }
    }
    if (el.tagName === 'img') {
      const asset = recordAsset(attr('src') ?? '', false)
      if (asset) {
        if (asset.role === 'catalog' && asset.product_id)
          productsShown.add(asset.product_id)
        if (context.brandLogoIds?.includes(asset.id)) hasBrandLogo = true
        if (!attr('alt')?.trim())
          add('images', 'Write descriptive alt text for every image.')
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
  if (products.some((p) => !productsShown.has(p.id)))
    add(
      'products',
      'Show the verified catalog image for each featured product.'
    )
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
  const money = /(?:[$€£]\s*\d[\d,]*(?:\.\d{1,2})?)/g
  if (
    [draft.subject, draft.preview_text].some(
      (text) => Array.from(text.matchAll(money)).length
    )
  )
    add('prices', 'Keep prices with their matching product inside the email.')
  if (Array.from(outside.matchAll(money)).length)
    add('prices', 'Keep each price inside its submitted product section.')
  for (const [index, section] of draft.sections.entries()) {
    const prices = Array.from(
      copyBlocks[index]!.text.matchAll(money),
      ([amount]) => amount.replace(/[\s,]/g, '')
    )
    if (!prices.length) continue
    const productsInSection = products.filter((product) => {
      const target = url(product.url)
      return (
        target &&
        [...section.html.matchAll(/href\s*=\s*["']([^"']+)["']/gi)].some(
          ([, href]) => {
            const link = url(href!.replaceAll('&amp;', '&'))
            return (
              link &&
              storeHost(link.hostname) === storeHost(target.hostname) &&
              link.pathname === target.pathname
            )
          }
        )
      )
    })
    if (
      context.omitPrices ||
      productsInSection.length !== 1 ||
      prices.some(
        (price) =>
          Number(price.slice(1)) !==
            Number(productsInSection[0]!.price.replace(/[\s$,€£]/g, '')) ||
          price[0] !== productsInSection[0]!.price.trim()[0]
      )
    )
      add(
        'prices',
        `Section ${section.id} contains a price without an exact catalog match. Submit each priced card as its own fragment inside the original grid, with its own matching product link.`
      )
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
    maxDiscountPercent: offer?.percent ?? 0,
    sendAt: context.sendAt
  }).failures)
    add('claims', failure.reason)
  for (const problem of hardProblems(html, {
    maxDiscountPercent: offer?.percent ?? 0,
    known: products.map((p) => p.title),
    brandName: store.brand.name,
    storeHosts: own ? [storeHost(own.hostname)] : [],
    subject: draft.subject,
    preheader: draft.preview_text
  }))
    add(problem.check, problem.problem)
  return { issues, links: [...links] }
}
