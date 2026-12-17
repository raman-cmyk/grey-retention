import 'server-only'
import type { Browser } from 'playwright-core'
import type { V9Section } from './contracts'
import type { CanvasBox } from './geometry'
import { captureV9Html } from './browser'

const escape = (s: string) =>
  s.replace(
    /[&<>"']/g,
    (c) =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ]!
  )
const allowed =
  /^(?:background(?:-color|-image|-size|-position|-repeat)?|color|font-(?:family|size|weight|style)|line-height|letter-spacing|text-(?:align|transform|decoration(?:-line|-color|-thickness)?|underline-offset|shadow)|white-space|border(?:-(?:radius|color|width|style|top|right|bottom|left))?|outline(?:-offset)?|box-shadow|opacity|transform(?:-origin)?|object-(?:fit|position)|overflow)$/

/** Redraws map-owned boxes and live text. A slot's source asset is provided
 * as a local PNG by the capture worker; model text cannot supply a URL. */
export function v9RedrawHtml(
  section: V9Section,
  images: ReadonlyMap<string, Buffer>
) {
  const output: string[] = []
  const position = (box: CanvasBox, z: number) =>
    `position:absolute;left:${box.x}px;top:${box.y}px;width:${box.w}px;height:${box.h}px;z-index:${z};box-sizing:border-box`
  const css = (style: object) =>
    Object.entries(style).flatMap(([key, value]) => {
      if (
        !allowed.test(key) ||
        (typeof value !== 'string' && typeof value !== 'number')
      )
        return []
      const raw = String(value)
      if (/[;{}<>"\\]|url\s*\(|expression\s*\(|var\s*\(|@/i.test(raw)) return []
      return [`${key}:${raw}`]
    })
  const png = (slot: string | undefined) => {
    if (!slot) return ''
    const bytes = images.get(slot)
    if (
      !bytes ||
      !bytes
        .subarray(0, 8)
        .equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    )
      throw new Error(`The redraw is missing a verified local PNG for ${slot}.`)
    return `<img alt="" src="data:image/png;base64,${bytes.toString('base64')}" style="display:block;width:100%;height:100%">`
  }
  for (const [index, layer] of section.layers.entries()) {
    const declarations: string[] = []
    const style = layer.style
    if (style && typeof style === 'object' && !Array.isArray(style))
      declarations.push(...css(style))
    if (typeof layer.color === 'string')
      declarations.push(...css({ 'background-color': layer.color }))
    if (typeof layer.opacity === 'number')
      declarations.push(...css({ opacity: layer.opacity }))
    if (layer.kind === 'linear gradient' || layer.kind === 'radial gradient') {
      if (!Array.isArray(layer.stops) || layer.stops.length < 2)
        throw new Error(
          `The redraw is missing measured gradient stops for ${layer.id}.`
        )
      const stops = layer.stops.map(
        (raw: { color?: unknown; alpha?: unknown; at_pct?: unknown }) => {
          if (
            typeof raw.color !== 'string' ||
            !/^#[0-9a-f]{6}$/i.test(raw.color) ||
            typeof raw.alpha !== 'number' ||
            raw.alpha < 0 ||
            raw.alpha > 1 ||
            typeof raw.at_pct !== 'number' ||
            raw.at_pct < 0 ||
            raw.at_pct > 100
          )
            throw new Error(
              `The redraw has an invalid gradient stop for ${layer.id}.`
            )
          const channels = raw.color
            .slice(1)
            .match(/../g)!
            .map((h) => Number.parseInt(h, 16))
          return `rgba(${channels.join(',')},${raw.alpha}) ${raw.at_pct}%`
        }
      )
      const direction =
        typeof layer.angle_deg === 'number' ? `${layer.angle_deg}deg, ` : ''
      const paint =
        layer.kind === 'radial gradient'
          ? 'radial-gradient('
          : `linear-gradient(${direction}`
      declarations.push(`background-image:${paint}${stops.join(',')})`)
    }
    const art = png(
      typeof layer.slot_id === 'string' ? layer.slot_id : undefined
    )
    if (!art && !declarations.length)
      throw new Error(
        `The redraw has no measured source or paint for layer ${layer.id}.`
      )
    output.push(
      `<div style="${position(layer.reach_px, index)};${declarations.join(';')}">${art}</div>`
    )
  }
  const paintNode = (nodes: V9Section['nodes']) => {
    for (const node of nodes) {
      const slot = node.slot_id ?? (node.vector_id ? node.vector_id : undefined)
      const art = png(slot)
      const content = art || escape(node.ref_text ?? '')
      const style = css(node.style)
      output.push(
        `<div data-node="${escape(node.id)}" style="${position(node.box_px, node.z ?? section.layers.length)};${escape(style.join(';'))}">${content}</div>`
      )
      paintNode(node.children ?? [])
    }
  }
  paintNode(section.nodes)
  const { canvas_width_px: width, height_px: height } = section
  return `<!doctype html><html><head><meta charset="utf-8"></head><body style="margin:0"><div style="position:relative;width:${width}px;height:${height}px;overflow:hidden">${output.join('')}</div></body></html>`
}

export async function redrawV9Section(
  section: V9Section,
  images: ReadonlyMap<string, Buffer>,
  launch?: () => Promise<Browser>
) {
  return captureV9Html(v9RedrawHtml(section, images), {
    width: section.canvas_width_px,
    height: Math.ceil(section.height_px),
    markedOnly: true,
    launch
  })
}
