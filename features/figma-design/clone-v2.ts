import { z } from 'zod'
import type { BrandArchive } from './archive'
import type { ArtworkDocument } from './artwork'
import { imageDigest } from './clone-quality'
import {
  categoryMapSchema,
  clonePlanEvidenceSchema,
  checkClonePlan,
  ClonePlanBlocked,
  type CloneGateFacts
} from './clone-plan-gates'
import { gatePlanFromDocument } from './clone-plan-adapter'

export const cloneTenantConfigSchema = z.strictObject({
  enabled: z.boolean(),
  designProvider: z.enum(['gemini', 'anthropic']).optional(),
  referenceOutput: z.enum(['claude_html', 'v9_html']).optional(),
  referenceV9: z
    .strictObject({
      colourMode: z.enum(['brand', 'reference']).default('brand'),
      enabledSince: z.iso.datetime().optional(),
      productLabels: z
        .record(
          z.string(),
          z.union([
            z.array(z.string().trim().min(1)).min(1),
            z.strictObject({
              title: z.string().trim().min(1),
              photoSha256: z.string().regex(/^[a-f0-9]{64}$/),
              lines: z.array(z.string().trim().min(1)).min(1)
            })
          ])
        )
        .default({}),
      verifiedPages: z.array(z.url({ protocol: /^https$/ })).default([])
    })
    .optional(),
  offerCode: z.string().min(1).max(100).optional(),
  categories: categoryMapSchema,
  references: z.record(
    z.string().regex(/^[a-f0-9]{64}$/),
    clonePlanEvidenceSchema
  )
})
const configSchema = z.record(z.uuid(), cloneTenantConfigSchema)
export type CloneTenantConfig = z.infer<typeof cloneTenantConfigSchema>
type CloneV2Environment = Record<string, string | undefined>
/** clone_v2 is OFF unless the server explicitly enables this exact tenant. */
export function cloneV2Config(
  tenantId: string,
  env: CloneV2Environment = process.env
) {
  if (env.CLONE_V2 !== 'true') return null
  const text = env.CLONE_V2_CONFIG_JSON ?? '{}'
  if (text.length > 1000000)
    throw Error('Exact clone blocked: clone_v2 configuration is too large.')
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw Error('Exact clone blocked: clone_v2 configuration is invalid.')
  }
  const parsed = configSchema.safeParse(value)
  if (!parsed.success)
    throw Error('Exact clone blocked: clone_v2 configuration is invalid.')
  const config = parsed.data[tenantId]
  if (!config?.enabled) return null
  if (config.categories.tenantId !== tenantId)
    throw Error('Exact clone blocked: clone_v2 category tenant mismatch.')
  return config
}
/** Called before returning ANY new or cached plan to the Figma worker. */
export function enforceCloneV2Plan(
  input: {
    tenantId: string
    original: Buffer
    document: ArtworkDocument
    archive: BrandArchive
    rules: unknown
    approvedOffer?: CloneGateFacts['offer']
    catalog?: unknown
  },
  env: CloneV2Environment = process.env
) {
  const config = cloneV2Config(input.tenantId, env)
  if (!config) return null
  const catalog = z
    .array(
      z.object({
        id: z.string(),
        title: z.string(),
        price_minor: z.int().nonnegative(),
        compare_at_minor: z.int().nonnegative().nullable().optional(),
        retired_at: z.string().nullable().optional(),
        featurable: z.boolean().optional()
      })
    )
    .parse(input.catalog ?? input.archive.knowledge.catalog)
  const rules = z
    .object({
      offer: z
        .object({ percent: z.number().min(0).max(100), code: z.string() })
        .nullable()
        .optional(),
      allowedProductIds: z.array(z.string()).optional()
    })
    .parse(input.rules)
  const refDigest = imageDigest(input.original)
  const evidence = config.references[refDigest] ?? null
  if (evidence && evidence.referenceDigest !== refDigest)
    throw Error('Exact clone blocked: clone_v2 source evidence mismatch.')
  const facts: CloneGateFacts = {
    tenantId: input.tenantId,
    products: catalog.map((p) => ({
      id: p.id,
      title: p.title,
      priceMinor: p.price_minor,
      compareAtMinor: p.compare_at_minor ?? null,
      active:
        !p.retired_at &&
        p.featurable !== false &&
        (!rules.allowedProductIds || rules.allowedProductIds.includes(p.id))
    })),
    offer:
      input.approvedOffer !== undefined
        ? input.approvedOffer
        : rules.offer
          ? { ...rules.offer, productIds: rules.allowedProductIds ?? null }
          : null,
    approvedClaims: [], // No unverified claim is promoted from a model or scraped prose.
    categories: config.categories,
    evidence
  }
  const plan = gatePlanFromDocument(input.document, input.archive, facts)
  const failures = checkClonePlan(plan, facts)
  if (failures.length) throw new ClonePlanBlocked(failures)
  return { plan, failures, referenceDigest: refDigest }
}
