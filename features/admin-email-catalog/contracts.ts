import { z } from 'zod'
import { fileKind, fileLimits } from '@/features/email-import/limits'
import {
  angles,
  emailTypes,
  industries,
  offerTypes,
  seasons
} from '@/features/intelligence/taxonomy'

export const catalogJob = 'admin.email_catalog'
export const catalogBucket = 'admin-email-library'
export const catalogPage = '/admin/templates'
export const catalogPageHref = '/admin/templates?view=email-library'
export const catalogAdminEndpoint =
  '/api/v1/admin/library-crawl?feature=email-library'
export const catalogQueueEndpoint =
  '/api/internal/library-crawl?feature=email-library'
export const catalogFileBytes = fileLimits.rawBytes
export const acceptedCatalogFiles =
  '.eml,.html,.htm,.txt,.png,.jpg,.jpeg,.webp,.pdf'
export const catalogEmailTypes = [
  ...emailTypes,
  'welcome',
  'abandoned_cart',
  'browse_abandonment',
  'post_purchase',
  'winback',
  'order_update',
  'account',
  'service'
] as const

export const catalogLabelsSchema = z.object({
  brand: z.string().trim().max(100),
  industry: z.enum(industries),
  niche: z.string().trim().max(100),
  emailType: z.enum(catalogEmailTypes),
  angle: z.enum(angles),
  offerType: z.enum(offerTypes),
  season: z.enum(seasons),
  summary: z.string().trim().min(1).max(380),
  keywords: z.array(z.string().trim().min(1).max(55)).max(10),
  confidence: z.number().min(0).max(1)
})

export type CatalogLabels = z.infer<typeof catalogLabelsSchema>

export function catalogFileKind(name: string) {
  if (/\.(png|jpe?g|webp)$/i.test(name)) return 'image'
  if (/\.pdf$/i.test(name)) return 'pdf'
  return fileKind(name)
}

export const figmaTargetSchema = z.object({
  file: z.string().regex(/^[a-zA-Z0-9]{1,128}$/),
  node: z
    .string()
    .regex(/^\d{1,20}:\d{1,20}$/)
    .optional()
})

export type FigmaTarget = z.infer<typeof figmaTargetSchema>
export const figmaFrameSchema = z.object({
  id: z.string().regex(/^\d{1,20}:\d{1,20}$/),
  title: z.string().min(1).max(200)
})

export function parseFigmaTarget(input: string): FigmaTarget | null {
  try {
    const url = new URL(input.trim())
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !['www.figma.com', 'figma.com'].includes(url.hostname)
    )
      return null
    const file = /^\/(?:design|file)\/([a-zA-Z0-9]{1,128})(?:\/|$)/.exec(
      url.pathname
    )?.[1]
    const nodes = url.searchParams.getAll('node-id')
    if (nodes.length > 1) return null
    return (
      figmaTargetSchema.safeParse({
        file,
        node: nodes.at(0)?.replace('-', ':')
      }).data ?? null
    )
  } catch {
    return null
  }
}

export function figmaLink(file: string, node?: string) {
  return `https://www.figma.com/design/${file}${node ? `?node-id=${node.replace(':', '-')}` : ''}`
}
