import type { V9Element } from './browser'
import type { V9Reference } from './run'

export const boundedEvidenceFormat = 'bounded-v1'

/** Keep representatives across the whole vertical range when evidence is dense. */
function withinBudget<T>(rows: T[], limit: number): T[] {
  const sizes = rows.map((row) => Buffer.byteLength(JSON.stringify(row)) + 1)
  const remaining = limit - 2
  const total = sizes.reduce((sum, size) => sum + size, 0)
  if (total <= remaining) return rows

  const result: T[] = []
  let used = 0
  const stride = Math.ceil(
    sizes.reduce((sum, size) => sum + size, 0) / remaining
  )
  for (let i = 0; i < rows.length; i += stride) {
    const size = sizes[i]!
    if (used + size > remaining) continue
    result.push(rows[i]!)
    used += size
  }
  return result
}

type Focus = { top_px: number; bottom_px: number }

const clippedText = (text: string) => text.slice(0, 240)
const overviewStyles = new Set([
  'background-color',
  'background-image',
  'color',
  'font-family',
  'font-size',
  'font-weight',
  'line-height',
  'letter-spacing',
  'text-transform',
  'box-shadow'
])
const safeStyles = (style: Record<string, string>, overview = false) =>
  Object.fromEntries(
    Object.entries(style).filter(
      ([key, value]) =>
        (!overview || overviewStyles.has(key)) &&
        value &&
        value.length <= 180 &&
        !/url\s*\(/i.test(value)
    )
  )

/** The full capture stays in Storage. The screenshot covers the whole design
 * while the section crop pairs with its measured DOM and nearby boundaries. */
export function boundedV9ReferenceEvidence(
  reference: V9Reference,
  focus?: Focus
) {
  // The measured raster format has no HTML or repeated style dictionaries.
  if (reference.reference_type !== 'html')
    return { ...reference.evidence, evidence_format: boundedEvidenceFormat }
  const elements =
    (reference.evidence as { elements?: V9Element[] }).elements ?? []
  const visible = elements.filter(
    (node) =>
      node.visible &&
      (!focus ||
        (node.box.y < focus.bottom_px &&
          node.box.y + node.box.h > focus.top_px))
  )
  const selected = focus
    ? visible
    : visible.filter(
        (node) =>
          node.lines.length ||
          node.image ||
          ['table', 'tr', 'section', 'header', 'footer'].includes(node.kind) ||
          node.style['background-color'] !== 'rgba(0, 0, 0, 0)'
      )
  const rows = selected.map((node) => ({
    id: node.id,
    kind: node.kind,
    parent: node.parent,
    box: node.box,
    ...(node.image ? { image: node.image } : {}),
    ...(node.lines.length
      ? {
          lines: node.lines.map((line) => ({
            ...line,
            text: clippedText(line.text)
          }))
        }
      : {}),
    style: safeStyles(node.style, !focus),
    ...(focus
      ? {
          ...(node.pseudo.before || node.pseudo.after
            ? {
                pseudo: {
                  before: node.pseudo.before && safeStyles(node.pseudo.before),
                  after: node.pseudo.after && safeStyles(node.pseudo.after)
                }
              }
            : {})
        }
      : {})
  }))
  const measured = withinBudget(rows, focus ? 96000 : 32000)
  return {
    evidence_format: boundedEvidenceFormat,
    note: 'The screenshot covers the entire reference. Element boxes use absolute canvas coordinates. Detailed DOM measurements accompany the section crop.',
    measured_elements: measured,
    visible_elements_in_scope: visible.length,
    measured_elements_included: measured.length
  }
}
