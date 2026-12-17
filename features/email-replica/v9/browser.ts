import 'server-only'
import { createHash } from 'node:crypto'
import type { Browser } from 'playwright-core'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { captureDocument } from '../capture'
import { measureRenderedLayout } from '../rendered-fidelity'
import type { CanvasBox, RenderedNode } from './geometry'
import type { V9Reference } from './run'

export type V9Element = RenderedNode & {
  kind: string
  parent: string | null
  style: Record<string, string>
  pseudo: {
    before: Record<string, string> | null
    after: Record<string, string> | null
  }
  lines: { box: CanvasBox; text: string }[]
  image?: {
    width: number
    height: number
    objectFit: string
    objectPosition: string
  }
}

/** Playwright evaluates this function in the isolated capture tab. */
export function measureV9Elements(markedOnly: boolean): V9Element[] {
  const rect = (r: DOMRect) => ({
    x: r.left + scrollX,
    y: r.top + scrollY,
    w: r.width,
    h: r.height
  })
  const properties = [
    'display',
    'position',
    'z-index',
    'opacity',
    'isolation',
    'overflow',
    'box-sizing',
    'width',
    'height',
    'top',
    'right',
    'bottom',
    'left',
    'transform',
    'transform-origin',
    'background-color',
    'background-image',
    'background-size',
    'background-position',
    'background-repeat',
    'color',
    'font-family',
    'font-size',
    'font-weight',
    'font-style',
    'text-align',
    'text-transform',
    'line-height',
    'letter-spacing',
    'white-space',
    'text-shadow',
    'text-decoration-line',
    'text-decoration-thickness',
    'text-decoration-color',
    'text-underline-offset',
    'box-shadow',
    'outline',
    'outline-offset',
    'border-top-left-radius',
    'border-top-right-radius',
    'border-bottom-left-radius',
    'border-bottom-right-radius',
    'filter',
    'clip-path',
    'object-position',
    'object-fit',
    'content',
    ...['top', 'right', 'bottom', 'left'].flatMap((side) => [
      'padding-' + side,
      'margin-' + side,
      'border-' + side + '-width',
      'border-' + side + '-color',
      'border-' + side + '-style'
    ])
  ]
  const style = (css: CSSStyleDeclaration) =>
    Object.fromEntries(properties.map((p) => [p, css.getPropertyValue(p)]))
  const elements = Array.from(
    document.body.querySelectorAll(markedOnly ? '[data-node]' : '*')
  )
  const ids = new Map<Element, string>()
  const result: V9Element[] = []
  for (const [index, element] of elements.entries()) {
    const id = markedOnly
      ? element.getAttribute('data-node')!
      : `dom-${index + 1}`
    const css = getComputedStyle(element)
    const box = rect(element.getBoundingClientRect())
    const visible =
      box.w > 0 &&
      box.h > 0 &&
      element.checkVisibility({
        opacityProperty: true,
        visibilityProperty: true
      })
    if (!visible && !markedOnly) continue
    ids.set(element, id)
    const lines = new Map<number, V9Element['lines'][number]>()
    for (const child of element.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE || !child.textContent?.trim())
        continue
      const range = document.createRange()
      // Character ranges preserve text split within a word by the renderer.
      let i = 0
      for (const char of child.textContent) {
        range.setStart(child, i)
        i += char.length
        range.setEnd(child, i)
        const bounds = rect(range.getBoundingClientRect())
        if (!bounds.w || !bounds.h) continue
        const previous = lines.get(bounds.y)
        if (previous) {
          const x = Math.min(previous.box.x, bounds.x)
          previous.box.w =
            Math.max(previous.box.x + previous.box.w, bounds.x + bounds.w) - x
          previous.box.x = x
          previous.box.h = Math.max(previous.box.h, bounds.h)
          previous.text += char
        } else lines.set(bounds.y, { box: bounds, text: char })
      }
    }
    const pseudo = (kind: '::before' | '::after') => {
      const values = getComputedStyle(element, kind)
      return values.content === 'none' || values.content === 'normal'
        ? null
        : style(values)
    }
    result.push({
      id,
      kind: element.tagName.toLowerCase(),
      parent: ids.get(element.parentElement!) ?? null,
      visible,
      box,
      style: style(css),
      pseudo: { before: pseudo('::before'), after: pseudo('::after') },
      lines: [...lines.values()],
      ...(element instanceof HTMLImageElement
        ? {
            image: {
              width: element.naturalWidth,
              height: element.naturalHeight,
              objectFit: css.objectFit,
              objectPosition: css.objectPosition
            }
          }
        : {})
    })
  }
  return result
}

async function openBrowser() {
  const [{ default: binary }, { chromium }] = await Promise.all([
    import('@sparticuz/chromium'),
    import('playwright-core')
  ])
  return chromium.launch({
    executablePath: await binary.executablePath(),
    args: binary.args.filter((arg) => arg !== '--disable-web-security'),
    headless: true,
    timeout: 15000
  })
}

export async function captureV9Html(
  html: string,
  options: {
    width?: number
    height?: number
    transparent?: boolean
    markedOnly?: boolean
    imageFetcher?: ImageFetcher
    launch?: () => Promise<Browser>
  } = {}
) {
  const safe = await captureDocument(html, options.imageFetcher, {
    highDensity: true
  })
  const browser = await (options.launch ?? openBrowser)()
  try {
    const context = await browser.newContext({
      viewport: { width: options.width ?? 390, height: options.height ?? 900 },
      deviceScaleFactor: 3,
      javaScriptEnabled: false,
      serviceWorkers: 'block'
    })
    await context.route('**/*', (route) => route.abort())
    const page = await context.newPage()
    await page.setContent(safe, { waitUntil: 'load', timeout: 15000 })
    let width = options.width ?? 390
    let layout = await page.evaluate(measureRenderedLayout, width)
    if (!options.width && layout.width > width) {
      width = layout.width
      if (width > 1200)
        throw new Error(
          'The reference canvas is wider than the browser capture supports.'
        )
      await page.setViewportSize({ width, height: 900 })
      layout = await page.evaluate(measureRenderedLayout, width)
    }
    if (layout.width > width || layout.height > 20000)
      throw new Error(
        'The email exceeds the measured canvas or full-length capture size.'
      )
    const elements = await page.evaluate(
      measureV9Elements,
      !!options.markedOnly
    )
    const bytes = await page.screenshot({
      type: 'png',
      omitBackground: options.transparent === true,
      ...(options.height
        ? { clip: { x: 0, y: 0, width, height: options.height } }
        : { fullPage: true }),
      animations: 'disabled',
      timeout: 15000
    })
    return {
      bytes,
      elements,
      reference: {
        digest: createHash('sha256').update(html).update(bytes).digest('hex'),
        reference_type: 'html',
        canvas_width_px: width,
        total_height_px: options.height ?? layout.height,
        capture_scale: 3,
        evidence: { html, elements },
        images: [{ mediaType: 'image/png', base64: bytes.toString('base64') }]
      } satisfies V9Reference
    }
  } finally {
    await browser.close()
  }
}
