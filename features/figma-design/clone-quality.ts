import { createHash } from 'node:crypto'
import { z } from 'zod'

export const cloneEngineVersion = '2026-12-16.1'
export const cloneLimits = {
  positionPx: 4,
  sizePx: 6,
  radiusPx: 2,
  iou: 0.85,
  matchedShare: 0.95,
  maskedSsim: 0.85,
  productIntegrity: 0.95,
  repairRounds: 3,
  artRetries: 2,
  concurrency: 3
} as const
export const cloneBoxSchema = z.strictObject({
  x: z.number().finite(),
  y: z.number().finite(),
  width: z.number().positive().max(20000),
  height: z.number().positive().max(20000)
})
export type CloneBox = z.infer<typeof cloneBoxSchema>
const id = z.string().min(1).max(120)
export const cloneDefectSchema = z.strictObject({
  id,
  elementId: id.nullable(),
  layerId: id.nullable(),
  category: z.enum([
    'position',
    'size',
    'missing',
    'extra',
    'paint_order',
    'rotation',
    'edge',
    'gradient',
    'text_fit',
    'text_style',
    'case',
    'shape',
    'hierarchy',
    'image_type',
    'scene',
    'icon',
    'colour_area',
    'detail_lost',
    'integrity',
    'evidence',
    'other'
  ]),
  severity: z.enum(['critical', 'major', 'minor']),
  evidence: z.string().min(1).max(1200),
  expected: z.string().max(800),
  actual: z.string().max(800)
})
export type CloneDefect = z.infer<typeof cloneDefectSchema>
export const sectionReviewSchema = z.strictObject({
  sectionId: id,
  firstImpression: z.string().min(1).max(500),
  details: z
    .array(
      z.strictObject({
        detail: z.string().min(1).max(500),
        status: z.enum(['PRESENT', 'WEAKENED', 'MISSING']),
        evidence: z.string().min(1).max(800)
      })
    )
    .max(100),
  verdict: z.enum(['PASS', 'FAIL']),
  defects: z.array(cloneDefectSchema).max(150),
  expectedDifferences: z.array(z.string().max(500)).max(50)
})
export type SectionReview = z.infer<typeof sectionReviewSchema>
export const wholeReviewSchema = z.strictObject({
  sameDesign: z.enum(['YES', 'NO']),
  verdict: z.enum(['PASS', 'FAIL']),
  issues: z
    .array(
      z.strictObject({
        sectionId: id,
        issue: z.string().min(1).max(1000),
        severity: z.enum(['critical', 'major', 'minor'])
      })
    )
    .max(100)
})
export type WholeReview = z.infer<typeof wholeReviewSchema>
export const elementMatchSchema = z.strictObject({
  elementId: id,
  reference: cloneBoxSchema,
  rendered: cloneBoxSchema.nullable(),
  referenceRadius: z.number().nonnegative().nullable(),
  renderedRadius: z.number().nonnegative().nullable()
})
export const sectionMetricsSchema = z.strictObject({
  sectionId: id,
  referenceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  renderDigest: z.string().regex(/^[a-f0-9]{64}$/),
  maskedSsim: z.number().min(-1).max(1).nullable(),
  maskShare: z.number().min(0).max(1),
  detectionComplete: z.boolean(),
  matches: z.array(elementMatchSchema).max(1000),
  extra: z.array(id).max(1000),
  edgeMaxDistance: z.number().nonnegative().nullable(),
  requiresEdge: z.boolean(),
  textFitVerified: z.boolean(),
  productIntegrity: z
    .array(
      z.strictObject({
        elementId: id,
        score: z.number().min(-1).max(1)
      })
    )
    .max(100),
  generatedProductIds: z.array(id).max(100)
})
export type SectionMetrics = z.infer<typeof sectionMetricsSchema>
export function imageDigest(bytes: Uint8Array) {
  return createHash('sha256').update(bytes).digest('hex')
}
export function boxIou(a: CloneBox, b: CloneBox) {
  const overlap =
    Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)) *
    Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y))
  return overlap / (a.width * a.height + b.width * b.height - overlap)
}
/** Independently computed evidence can only tighten a model's verdict. */
export function sectionQuality(raw: SectionMetrics, judgment: SectionReview) {
  const metrics = sectionMetricsSchema.parse(raw)
  const review = sectionReviewSchema.parse(judgment)
  if (metrics.sectionId !== review.sectionId)
    throw Error('clone_review_section_mismatch')
  const reasons: string[] = []
  if (!metrics.detectionComplete)
    reasons.push('Element measurement is incomplete')
  if (!metrics.textFitVerified) reasons.push('Text fit has not been measured')
  if (
    metrics.maskedSsim === null ||
    metrics.maskedSsim < cloneLimits.maskedSsim
  )
    reasons.push(
      'Masked layout similarity is below the pass bar or unavailable'
    )
  // Masking an entire flattened panel would manufacture a perfect score.
  if (metrics.maskShare > 0.6)
    reasons.push('Too much of the section is masked to verify its design')
  if (!metrics.matches.length) reasons.push('No measured element matches')
  const missing = metrics.matches.filter((m) => !m.rendered)
  if (missing.length) reasons.push('Measured reference elements are missing')
  if (metrics.extra.length) reasons.push('Unexpected elements were added')
  const close = metrics.matches.filter(
    (m) =>
      m.rendered &&
      Math.abs(m.reference.x - m.rendered.x) <= cloneLimits.positionPx &&
      Math.abs(m.reference.y - m.rendered.y) <= cloneLimits.positionPx &&
      Math.abs(m.reference.width - m.rendered.width) <= cloneLimits.sizePx &&
      Math.abs(m.reference.height - m.rendered.height) <= cloneLimits.sizePx &&
      boxIou(m.reference, m.rendered) >= cloneLimits.iou &&
      (m.referenceRadius === null ||
        (m.renderedRadius !== null &&
          Math.abs(m.referenceRadius - m.renderedRadius) <=
            cloneLimits.radiusPx))
  )
  if (
    close.length / Math.max(1, metrics.matches.length) <
    cloneLimits.matchedShare
  )
    reasons.push('Measured element geometry differs from the reference')
  if (
    metrics.requiresEdge &&
    (metrics.edgeMaxDistance === null ||
      metrics.edgeMaxDistance > cloneLimits.positionPx)
  )
    reasons.push('A required curved or diagonal edge is missing or displaced')
  for (const productId of metrics.generatedProductIds) {
    const checks = metrics.productIntegrity.filter(
      (p) => p.elementId === productId
    )
    if (checks.length !== 1 || checks[0].score < cloneLimits.productIntegrity)
      reasons.push(
        'Generated artwork product integrity is unverified: ' + productId
      )
  }
  if (
    review.verdict !== 'PASS' ||
    review.defects.some((d) => d.severity !== 'minor')
  )
    reasons.push('Visual review found unresolved defects')
  if (
    !review.details.length ||
    review.details.some((d) => d.status !== 'PRESENT')
  )
    reasons.push('Distinctive reference details are missing or unverified')
  return { sectionId: metrics.sectionId, pass: reasons.length === 0, reasons }
}
export const repairTicketSchema = z.strictObject({
  ticketId: id,
  agent: z.enum([
    'ANALYST',
    'SLOT_MAPPER',
    'ART_GENERATOR',
    'COPY_FITTER',
    'BUILDER',
    'HUMAN'
  ]),
  sectionId: id,
  elementIds: z.array(id).max(100),
  defectIds: z.array(id).min(1).max(100),
  rootCause: z.string().min(1).max(1000),
  instruction: z.string().min(1).max(2000),
  doneWhen: z.string().min(1).max(1000)
})
export type RepairTicket = z.infer<typeof repairTicketSchema>
export const repairPlanSchema = z.strictObject({
  round: z.int().min(1).max(cloneLimits.repairRounds),
  tickets: z.array(repairTicketSchema).max(200),
  rebuildSections: z.array(id).max(42),
  escalations: z
    .array(
      z.strictObject({ sectionId: id, reason: z.string().min(1).max(1000) })
    )
    .max(100)
})
export type RepairPlan = z.infer<typeof repairPlanSchema>
export function assertQualityCoverage(
  expected: readonly string[],
  metrics: readonly SectionMetrics[],
  reviews: readonly SectionReview[],
  whole: WholeReview
) {
  const keys = (items: readonly { sectionId: string }[]) =>
    items.map((i) => i.sectionId)
  for (const actual of [keys(metrics), keys(reviews)])
    if (
      new Set(actual).size !== actual.length ||
      actual.length !== expected.length ||
      expected.some((k) => !actual.includes(k))
    )
      throw Error('clone_review_incomplete_coverage')
  const sections = expected.map((k) =>
    sectionQuality(
      metrics.find((m) => m.sectionId === k)!,
      reviews.find((r) => r.sectionId === k)!
    )
  )
  const final = wholeReviewSchema.parse(whole)
  const pass =
    sections.every((s) => s.pass) &&
    final.sameDesign === 'YES' &&
    final.verdict === 'PASS' &&
    final.issues.every((i) => i.severity === 'minor')
  return { pass, sections, whole: final }
}
