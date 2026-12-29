import 'server-only'
import { parse, serialize, type DefaultTreeAdapterTypes as T } from 'parse5'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import { imageRefs, dataUri, sniffImage } from '@/features/inbox/images'
import { createImageFetcher } from '@/features/inbox/image-fetch'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { measureRenderedLayout, type RenderedLayout } from './rendered-fidelity'

// Ask CDNs only for formats verified by sniffImage below. The shared fetcher
// also advertises AVIF, which may be returned even for a .png URL.
const captureImageFetcher = createImageFetcher({
  accept: 'image/webp,image/png,image/jpeg,image/gif'
})

export const fetchCaptureImage =
  captureImageFetcher.fetch.bind(captureImageFetcher)

export type DesignCapture = RenderedLayout & {
  bytes: Uint8Array
  markedText?: { id: string; text: string; visible: boolean; inside: boolean }[]
  /**
   * PHOTO-TAG-001: the page cut into slices top to bottom, for the design
   * inspector (a long email shrunk to one picture is unreadable).
   */
  tiles?: { y: number; height: number; bytes: Uint8Array }[]
}
export type CaptureDesign = (
  html: string,
  width?: number,
  options?: {
    tiles?: boolean
    textMarker?: string
    inspectArtwork?: boolean
    resolveImage?: ImageFetcher['fetch']
    /** A font that does not load is left out: the text shows in the next one. */
    skipMissingFonts?: boolean
    onMissingResource?: (url: string) => void
    scale?: 1 | 2 | 3
  }
) => Promise<DesignCapture>

/** At most this many slices, each at least `minTile` px tall. */
export const maxTiles = 7
const minTile = 900

/** All network access happens through the DNS-pinned downloader. The browser
 * receives only sanitized markup and embedded pixels, and cannot make requests. */
export async function captureDocument(
  html: string,
  fetcher: ImageFetcher = captureImageFetcher,
  options: {
    highDensity?: boolean
    /** A font that does not load is left out: the text shows in the next one. */
    skipMissingFonts?: boolean
    onMissingResource?: (url: string) => void
  } = {}
) {
  if (Buffer.byteLength(html) > 2_000_000)
    throw new Error('This email exceeds the full-design capture limit.')
  const until = Date.now() + 45000
  const remainingMs = () => {
    const ms = until - Date.now()
    if (ms <= 0)
      throw new Error(
        'The reference capture timed out. Retry this saved design.'
      )
    return ms
  }
  const doc = parse(originalPreviewHtml(html))
  const walk = (parent: T.ParentNode) => {
    for (const node of parent.childNodes) {
      if (!('tagName' in node)) continue
      node.attrs = node.attrs.filter((a) => a.name !== 'srcset')
      if (
        node.tagName === 'meta' &&
        node.attrs.some(
          (a) =>
            a.name === 'http-equiv' &&
            a.value.toLowerCase() === 'content-security-policy'
        )
      ) {
        const policy = node.attrs.find((a) => a.name === 'content')
        if (policy)
          policy.value =
            "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; frame-src 'none'; object-src 'none'; base-uri 'none'; form-action 'none'; sandbox"
      }
      if (node.tagName === 'style') {
        for (const child of node.childNodes)
          if (child.nodeName === '#text') {
            const text = child as T.TextNode
            text.value = text.value
              .replace(/@import[^;]*;/gi, '')
              .replace(/(?:animation|transition)[^:;{}]*:[^;}]*;?/gi, '')
          }
      }
      walk(node)
    }
  }
  walk(doc)
  let safe = serialize(doc)
  // Preserve saved brand web fonts in the preview. They are downloaded through
  // the same public-DNS/redirect guards and embedded before Chromium starts.
  const faces = [...safe.matchAll(/@font-face\s*\{[^}]*\}/gi)].map((m) => m[0])
  const fontRefs = [
    ...new Map(
      faces
        .flatMap((face) => imageRefs(`<style>${face}</style>`))
        .map((ref) => [ref.ref, ref])
    ).values()
  ]
  if (fontRefs.length > 8)
    throw new Error('This design exceeds the web-font capture budget.')
  const fonts = createImageFetcher({
    accept: 'font/woff2,font/woff,application/octet-stream',
    types: /^(?:font\/|application\/(?:font|x-font|octet-stream))/i,
    protocols: ['https:'],
    ports: ['443']
  })
  for (const ref of fontRefs) {
    const font = await fonts.fetch(ref.target, {
      maxBytes: 2_000_000,
      timeoutMs: Math.min(5000, remainingMs())
    })
    if (!font.ok && options.skipMissingFonts) {
      safe = safe.replaceAll(ref.ref, 'data:,')
      continue
    }
    if (!font.ok && options.onMissingResource) {
      options.onMissingResource(ref.target)
      safe = safe.replaceAll(ref.ref, 'data:,')
      continue
    }
    if (!font.ok)
      throw new Error(
        'A font needed by this design could not load. Retry the render.'
      )
    const bytes = Buffer.from(font.bytes),
      magic = bytes.subarray(0, 4).toString('ascii')
    const type =
      magic === 'wOF2'
        ? 'font/woff2'
        : magic === 'wOFF'
          ? 'font/woff'
          : magic === 'OTTO'
            ? 'font/otf'
            : bytes[0] === 0 &&
                bytes[1] === 1 &&
                bytes[2] === 0 &&
                bytes[3] === 0
              ? 'font/ttf'
              : null
    if (!type && options.skipMissingFonts) {
      safe = safe.replaceAll(ref.ref, 'data:,')
      continue
    }
    if (!type) throw new Error('A design font could not be read.')
    safe = safe.replaceAll(
      ref.ref,
      `data:${type};base64,${bytes.toString('base64')}`
    )
  }
  // imageRefs deliberately caps ingestion at 60. Capture counts all distinct
  // resources itself, so a long sliced email is not silently truncated at 60.
  const targets = new Map<string, ReturnType<typeof imageRefs>[number]>()
  let remaining = safe.replace(/@font-face\s*\{[^}]*\}/gi, '')
  for (let batch = 0; batch < 3; batch++) {
    const refs = imageRefs(remaining)
    for (const ref of refs) {
      targets.set(ref.ref, ref)
      remaining = remaining.replaceAll(ref.ref, '')
    }
    if (refs.length < 60) break
  }
  if (targets.size > 120)
    throw new Error('This design has too many resources to capture safely.')
  let total = 0
  const refs = [...targets.values()]
  // Six concurrent downloads; neither image count nor total network time grows unbounded.
  const embedded = new Map<string, string>()
  let next = 0
  await Promise.all(
    Array.from({ length: Math.min(6, refs.length) }, async () => {
      while (next < refs.length) {
        const ref = refs[next++]!
        if (ref.source === 'cid')
          throw new Error(
            'The archived email is missing an embedded picture. Choose another reference.'
          )
        const inline = ref.source === 'inline' ? dataUri(ref.target) : null
        const result = inline
          ? { ok: true as const, bytes: inline }
          : await fetcher.fetch(ref.target, {
              // A 3× reference may use larger source artwork. The same
              // aggregate capture budget still applies across all pictures.
              maxBytes: options.highDensity ? 12_000_000 : 3_000_000,
              timeoutMs: Math.min(7000, remainingMs())
            })
        const type = result.ok && sniffImage(result.bytes)
        if (!result.ok || !type) {
          if (options.onMissingResource) {
            options.onMissingResource(ref.target)
            embedded.set(
              ref.ref,
              'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'
            )
            continue
          }
          throw new Error(
            result.ok
              ? 'A picture in this reference could not be rendered.'
              : 'A picture in this reference could not load. Retry the capture or choose another design.'
          )
        }
        total += result.bytes.length
        if (total > 24_000_000)
          throw new Error('This design exceeds the capture image budget.')
        embedded.set(
          ref.ref,
          `data:${type.contentType};base64,${Buffer.from(result.bytes).toString('base64')}`
        )
      }
    })
  )
  // Longest first prevents a URL that is a prefix of another changing both.
  for (const [ref, image] of [...embedded].sort(
    (a, b) => b[0].length - a[0].length
  ))
    safe = safe.replaceAll(ref, image)
  return safe
}

export const captureDesign: CaptureDesign = async (
  html,
  width = 600,
  options = {}
) => {
  const htmlDocument = await captureDocument(
    html,
    options.resolveImage ? { fetch: options.resolveImage } : undefined,
    {
      onMissingResource: options.onMissingResource,
      skipMissingFonts: options.skipMissingFonts,
      highDensity: (options.scale ?? 1) > 1
    }
  )
  const [{ default: binary }, { chromium }] = await Promise.all([
    import('@sparticuz/chromium'),
    import('playwright-core')
  ])
  const browser = await chromium.launch({
    executablePath: await binary.executablePath(),
    args: binary.args.filter((arg) => arg !== '--disable-web-security'),
    headless: true,
    timeout: 15000
  })
  try {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: options.scale ?? 1,
      javaScriptEnabled: false,
      serviceWorkers: 'block'
    })
    await context.route('**/*', (route) => route.abort())
    const page = await context.newPage()
    await page.setContent(htmlDocument, { waitUntil: 'load', timeout: 15000 })
    const size = await page.evaluate(measureRenderedLayout, {
      canvasWidth: width,
      inspectArtwork: options.inspectArtwork ?? false,
      tolerateBrokenImages: Boolean(options.onMissingResource)
    })
    let markedText: DesignCapture['markedText']
    if (options.textMarker) {
      if (!/^data-[a-z-]{1,50}$/.test(options.textMarker))
        throw Error('Invalid text marker')
      markedText = await page.evaluate(
        ({ marker, width }) =>
          [...document.querySelectorAll('[' + marker + ']')].map((el) => {
            const box = el.getBoundingClientRect()
            let visible = box.width > 0 && box.height > 0,
              node: Element | null = el
            while (node) {
              const css = getComputedStyle(node)
              if (
                css.display === 'none' ||
                css.visibility === 'hidden' ||
                Number(css.opacity) === 0
              )
                visible = false
              node = node.parentElement
            }
            return {
              id: el.getAttribute(marker) ?? '',
              text: el.textContent ?? '',
              visible,
              inside: box.x >= -1 && box.right <= width + 1
            }
          }),
        { marker: options.textMarker, width }
      )
    }
    if (size.width > 1200 || size.height > 20000)
      throw new Error('This email exceeds the full-length render dimensions.')
    const bytes = await page.screenshot({
      type: 'jpeg',
      quality: 82,
      fullPage: true,
      animations: 'disabled',
      timeout: 15000
    })
    if (bytes.length > 6_000_000)
      throw new Error('The full-length preview exceeds the image budget.')
    if (!options.tiles)
      return { bytes, ...size, ...(markedText ? { markedText } : {}) }
    const tileHeight = Math.max(minTile, Math.ceil(size.height / maxTiles))
    const tiles: NonNullable<DesignCapture['tiles']> = []
    for (
      let y = 0;
      y < size.height && tiles.length < maxTiles;
      y += tileHeight
    ) {
      const height = Math.min(tileHeight, size.height - y)
      if (height < 8) break
      tiles.push({
        y,
        height,
        bytes: await page.screenshot({
          type: 'jpeg',
          quality: 80,
          fullPage: true,
          clip: { x: 0, y, width: size.width, height },
          animations: 'disabled',
          timeout: 15000
        })
      })
    }
    return { bytes, ...size, tiles }
  } finally {
    await browser.close()
  }
}

/**
 * DES-V2-001: cut a saved reference screenshot into its sections, so each
 * section builder sees only its own part. The picture is already captured
 * (no network); the browser only crops it.
 */
export type CaptureCrops = (
  image: Uint8Array,
  width: number,
  boxes: { y: number; height: number }[]
) => Promise<Uint8Array[]>

export const captureCrops: CaptureCrops = async (image, width, boxes) => {
  if (!boxes.length) return []
  const [{ default: binary }, { chromium }] = await Promise.all([
    import('@sparticuz/chromium'),
    import('playwright-core')
  ])
  const browser = await chromium.launch({
    executablePath: await binary.executablePath(),
    args: binary.args.filter((arg) => arg !== '--disable-web-security'),
    headless: true,
    timeout: 15000
  })
  try {
    const context = await browser.newContext({
      viewport: { width, height: 900 },
      deviceScaleFactor: 1,
      javaScriptEnabled: false,
      serviceWorkers: 'block'
    })
    await context.route('**/*', (route) => route.abort())
    const page = await context.newPage()
    await page.setContent(
      `<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'"></head><body style="margin:0"><img alt="" style="display:block;width:${width}px" src="data:image/jpeg;base64,${Buffer.from(image).toString('base64')}"></body></html>`,
      { waitUntil: 'load', timeout: 15000 }
    )
    const total = await page.evaluate(() => document.body.scrollHeight)
    const crops: Uint8Array[] = []
    for (const box of boxes) {
      const y = Math.max(0, Math.min(Math.round(box.y), total - 1))
      const height = Math.max(
        8,
        Math.min(Math.round(box.height), 3000, total - y)
      )
      crops.push(
        await page.screenshot({
          type: 'jpeg',
          quality: 80,
          fullPage: true,
          clip: { x: 0, y, width, height },
          timeout: 15000
        })
      )
    }
    return crops
  } finally {
    await browser.close()
  }
}
