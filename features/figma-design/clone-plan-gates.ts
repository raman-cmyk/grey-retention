import { createHash } from 'node:crypto'
import { z } from 'zod'

const id = z.string().min(1).max(200)
const digest = z.string().regex(/^[a-f0-9]{64}$/)
export const categoryMapSchema = z.strictObject({
  tenantId: z.uuid(),
  categories: z
    .array(
      z.strictObject({
        name: id,
        productIds: z.array(id).max(10000),
        evidence: z.array(z.string().min(1).max(1000)).min(1).max(100)
      })
    )
    .max(100),
  approval: z
    .strictObject({
      digest,
      approvedBy: z.uuid(),
      approvedAt: z.iso.datetime()
    })
    .nullable()
})
export type CloneCategoryMap = z.infer<typeof categoryMapSchema>
export function categoryMapDigest(
  map: Pick<CloneCategoryMap, 'tenantId' | 'categories'>
) {
  return createHash('sha256')
    .update(
      JSON.stringify({
        tenantId: map.tenantId,
        categories: map.categories
          .map((c) => ({
            name: c.name.trim().toLowerCase(),
            productIds: [...new Set(c.productIds)].sort(),
            evidence: [...new Set(c.evidence)].sort()
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
      })
    )
    .digest('hex')
}
export const clonePlanEvidenceSchema = z.strictObject({
  referenceDigest: digest,
  // Human-audited Phase 1 inventory; C2/C7 replace this in later phases.
  sections: z
    .array(
      z.strictObject({
        sectionId: id,
        category: id.nullable(),
        offerRequired: z.boolean()
      })
    )
    .min(1)
    .max(100),
  productCounts: z.record(id, z.int().nonnegative().max(100)).optional(),
  sourceProductRepeats: z
    .array(
      z
        .array(z.strictObject({ sectionId: id, elementId: id }))
        .min(2)
        .max(100)
    )
    .max(100)
    .optional(),
  sourceImageRepeats: z
    .array(
      z
        .array(z.strictObject({ sectionId: id, elementId: id }))
        .min(2)
        .max(100)
    )
    .max(100)
    .optional(),
  productRepeatLimits: z.record(id, z.int().positive().max(100)),
  imageRepeatLimits: z.record(id, z.int().positive().max(100)),
  complete: z.boolean()
})
export type ClonePlanEvidence = z.infer<typeof clonePlanEvidenceSchema>
export const cloneGatePlanSchema = z.strictObject({
  tenantId: z.uuid(),
  sections: z
    .array(
      z.strictObject({
        sectionId: id,
        products: z
          .array(z.strictObject({ elementId: id, productId: id }))
          .max(300),
        images: z
          .array(z.strictObject({ elementId: id, imageId: id }))
          .max(300),
        texts: z
          .array(
            z.strictObject({
              elementId: id,
              role: z.enum([
                'headline',
                'description',
                'price',
                'offer',
                'other'
              ]),
              text: z.string().min(1).max(10000),
              productId: id.nullable(),
              priceMinor: z.int().nonnegative().nullable(),
              compareAt: z.boolean(),
              percent: z.number().min(0).max(100).nullable(),
              code: z.string().max(100).nullable(),
              claim: z.string().max(10000).nullable()
            })
          )
          .max(500)
      })
    )
    .min(1)
    .max(100),
  unresolved: z
    .array(
      z.strictObject({
        sectionId: id,
        reason: z.string().min(1).max(1000),
        gate: z.enum(['G2', 'G9']).optional(),
        elementId: id.optional()
      })
    )
    .max(1000)
})
export type CloneGatePlan = z.infer<typeof cloneGatePlanSchema>
export type CloneGateFacts = {
  tenantId: string
  products: {
    id: string
    title: string
    priceMinor: number
    compareAtMinor: number | null
    active: boolean
  }[]
  offer: {
    percent: number
    code: string
    productIds: string[] | null
    automatic?: boolean
  } | null
  approvedClaims: string[]
  categories: CloneCategoryMap | null
  evidence: ClonePlanEvidence | null
}
export type PlanGateFailure = {
  gate: 'G1' | 'G2' | 'G3' | 'G9'
  sectionIds: string[]
  elementIds: string[]
  reason: string
  step: 'SLOT_MAPPER' | 'COPY_FITTER' | 'HUMAN'
}
const normal = (s: string) =>
  s.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()
/** Multiset word Dice score. Includes short repeated descriptions, not only paragraphs. */
export function descriptionSimilarity(a: string, b: string) {
  const words = (s: string) => normal(s).match(/[\p{L}\p{N}]+/gu) ?? []
  const left = words(a),
    right = words(b),
    counts = new Map<string, number>()
  for (const word of left) counts.set(word, (counts.get(word) ?? 0) + 1)
  let common = 0
  for (const word of right)
    if (counts.get(word)) {
      common++
      counts.set(word, counts.get(word)! - 1)
    }
  return left.length + right.length
    ? (2 * common) / (left.length + right.length)
    : 0
}
export function checkClonePlan(
  raw: CloneGatePlan,
  facts: CloneGateFacts
): PlanGateFailure[] {
  const plan = cloneGatePlanSchema.parse(raw),
    failures: PlanGateFailure[] = []
  if (
    plan.tenantId !== facts.tenantId ||
    (facts.categories && facts.categories.tenantId !== facts.tenantId)
  )
    throw Error('clone_gate_wrong_tenant')
  const fail = (
    gate: PlanGateFailure['gate'],
    sectionIds: string[],
    elementIds: string[],
    reason: string,
    step: PlanGateFailure['step'] = 'SLOT_MAPPER'
  ) =>
    failures.push({
      gate,
      sectionIds: [...new Set(sectionIds)],
      elementIds: [...new Set(elementIds)],
      reason,
      step
    })
  const sectionIds = plan.sections.map((s) => s.sectionId)
  if (new Set(sectionIds).size !== sectionIds.length)
    throw Error('clone_gate_duplicate_section')
  const evidence = facts.evidence
    ? clonePlanEvidenceSchema.parse(facts.evidence)
    : null
  if (
    !evidence?.complete ||
    evidence.sections.length !== sectionIds.length ||
    sectionIds.some(
      (s) => evidence.sections.filter((e) => e.sectionId === s).length !== 1
    )
  ) {
    fail(
      'G1',
      sectionIds,
      [],
      'Reference repetition inventory is incomplete; repeats cannot be approved.',
      'HUMAN'
    )
    fail(
      'G2',
      sectionIds,
      [],
      'Reference section categories have not been verified.',
      'HUMAN'
    )
    fail(
      'G9',
      sectionIds,
      [],
      'Reference offer locations have not been verified.',
      'HUMAN'
    )
  }
  for (const [kind, limits] of [
    ['products', evidence?.productRepeatLimits],
    ['images', evidence?.imageRepeatLimits]
  ] as const) {
    const uses = new Map<string, { sectionId: string; elementId: string }[]>()
    for (const s of plan.sections)
      for (const p of s[kind]) {
        const key = 'productId' in p ? p.productId : p.imageId
        uses.set(key, [
          ...(uses.get(key) ?? []),
          { sectionId: s.sectionId, elementId: p.elementId }
        ])
      }
    for (const [key, list] of uses)
      if (
        list.length > (limits?.[key] ?? 1) &&
        !(
          new Set(list.map((p) => p.sectionId + ':' + p.elementId)).size ===
            list.length &&
          (kind === 'products'
            ? evidence?.sourceProductRepeats
            : evidence?.sourceImageRepeats
          )?.some((group) =>
            list.every((p) =>
              group.some(
                (g) =>
                  g.sectionId === p.sectionId && g.elementId === p.elementId
              )
            )
          )
        )
      )
        fail(
          'G1',
          list.map((p) => p.sectionId),
          list.map((p) => p.elementId),
          `${kind === 'products' ? 'Product' : 'Image'} ${key} used ${list.length} times in ${list.map((p) => p.sectionId).join(', ')}; reference allows ${limits?.[key] ?? 1}.`
        )
  }
  const pairs = new Map<string, string[]>()
  for (const s of plan.sections) {
    const ids = [...new Set(s.products.map((p) => p.productId))].sort()
    for (let a = 0; a < ids.length; a++)
      for (let b = a + 1; b < ids.length; b++) {
        const key = ids[a] + ' + ' + ids[b]
        pairs.set(key, [...(pairs.get(key) ?? []), s.sectionId])
      }
  }
  for (const [pair, sections] of pairs)
    if (sections.length > 1)
      fail(
        'G1',
        sections,
        [],
        `The same product pair (${pair}) appears in ${sections.join(', ')}.`
      )
  const map = facts.categories
    ? categoryMapSchema.parse(facts.categories)
    : null
  const approved =
    !!map?.approval && map.approval.digest === categoryMapDigest(map)
  if (!approved)
    fail(
      'G2',
      sectionIds,
      [],
      'The brand category map needs owner approval of its current revision.',
      'HUMAN'
    )
  for (const s of plan.sections) {
    const category = evidence?.sections.find(
      (e) => e.sectionId === s.sectionId
    )?.category
    const allowed = map?.categories.find(
      (c) => normal(c.name) === normal(category ?? '')
    )
    for (const p of s.products) {
      const product = facts.products.find(
        (f) => f.id === p.productId && f.active
      )
      if (!product)
        fail(
          'G2',
          [s.sectionId],
          [p.elementId],
          `Product ${p.productId} is absent from the active catalog.`
        )
      // A verified null category means a general hero, not an unverified
      // category. Missing/incomplete evidence and inactive products fail above.
      if (category && (!allowed || !allowed.productIds.includes(p.productId)))
        fail(
          'G2',
          [s.sectionId],
          [p.elementId],
          `${product?.title ?? p.productId} does not have approved membership in ${category ?? 'this unverified category'}.`
        )
    }
  }
  const descriptions = plan.sections.flatMap((s) =>
    s.texts
      .filter((t) => t.role === 'description')
      .map((t) => ({ ...t, sectionId: s.sectionId }))
  )
  for (let i = 0; i < descriptions.length; i++)
    for (let j = i + 1; j < descriptions.length; j++) {
      const a = descriptions[i],
        b = descriptions[j]
      if (descriptionSimilarity(a.text, b.text) > 0.7)
        fail(
          'G3',
          [a.sectionId, b.sectionId],
          [a.elementId, b.elementId],
          'Product descriptions are over 70% similar.',
          'COPY_FITTER'
        )
    }
  for (const s of plan.sections)
    for (const t of s.texts) {
      if (/\b(?:USD|TBD|lorem|ipsum)\b/i.test(t.text))
        fail(
          'G3',
          [s.sectionId],
          [t.elementId],
          `Filler in ${t.elementId}: ${t.text.slice(0, 120)}`,
          'COPY_FITTER'
        )
      const unbroken = normal(t.text.replace(/[-\u00ad]\s*\n\s*/g, ''))
      if (
        /[-\u00ad]\s*\n/.test(t.text) &&
        facts.products.some((p) =>
          unbroken.includes(normal(p.title.replace(/-/g, '')))
        )
      )
        fail(
          'G3',
          [s.sectionId],
          [t.elementId],
          'A product name is broken by a hyphen at the line end.',
          'COPY_FITTER'
        )
      if (t.priceMinor !== null) {
        const p = facts.products.find((p) => p.id === t.productId && p.active)
        const expected = t.compareAt ? p?.compareAtMinor : p?.priceMinor
        // An explicitly approved discount is the only additional price allowed.
        const sale =
          p &&
          facts.offer?.automatic &&
          (!facts.offer.productIds || facts.offer.productIds.includes(p.id))
            ? Math.round((p.priceMinor * (100 - facts.offer.percent)) / 100)
            : null
        if (
          !p ||
          expected == null ||
          (t.priceMinor !== expected && (t.compareAt || t.priceMinor !== sale))
        )
          fail(
            'G9',
            [s.sectionId],
            [t.elementId],
            `Price ${t.priceMinor} minor units does not match verified ${t.compareAt ? 'compare-at' : 'catalog/approved offer'} price for ${p?.title ?? t.productId ?? 'an unidentified product'}.`,
            'COPY_FITTER'
          )
      }
      if (
        t.percent !== null &&
        (!facts.offer ||
          t.percent !== facts.offer.percent ||
          (t.productId &&
            facts.offer.productIds &&
            !facts.offer.productIds.includes(t.productId)))
      )
        fail(
          'G9',
          [s.sectionId],
          [t.elementId],
          `${t.percent}% does not match the approved offer.`,
          'COPY_FITTER'
        )
      if (
        t.code &&
        (!facts.offer || normal(t.code) !== normal(facts.offer.code))
      )
        fail(
          'G9',
          [s.sectionId],
          [t.elementId],
          'Discount code does not match the approved offer.',
          'COPY_FITTER'
        )
      if (
        t.claim &&
        !facts.approvedClaims.some((c) => normal(c) === normal(t.claim!))
      )
        fail(
          'G9',
          [s.sectionId],
          [t.elementId],
          `Unverified claim: ${t.claim.slice(0, 180)}`,
          'COPY_FITTER'
        )
    }
  if (facts.offer)
    for (const e of evidence?.sections ?? [])
      if (e.offerRequired) {
        const s = plan.sections.find((s) => s.sectionId === e.sectionId)
        if (
          !s?.texts.some(
            (t) =>
              ['headline', 'offer'].includes(t.role) &&
              t.percent === facts.offer!.percent
          )
        )
          fail(
            'G9',
            [e.sectionId],
            [],
            'The reference offer headline/band must contain the approved offer; a slogan cannot replace it.',
            'COPY_FITTER'
          )
      }
  for (const gap of plan.unresolved)
    fail(
      gap.gate ?? 'G9',
      [gap.sectionId],
      gap.elementId ? [gap.elementId] : [],
      'Plan evidence incomplete: ' + gap.reason,
      'HUMAN'
    )
  return failures
}
export class ClonePlanBlocked extends Error {
  readonly failures: PlanGateFailure[]
  constructor(failures: PlanGateFailure[]) {
    super(
      'Exact clone blocked: ' +
        [...new Set(failures.map((f) => f.gate))].join(', ') +
        ' failed. ' +
        failures.map((f) => f.gate + ': ' + f.reason).join(' | ')
    )
    this.failures = failures
    this.name = 'ClonePlanBlocked'
  }
}
