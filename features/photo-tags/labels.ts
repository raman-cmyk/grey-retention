import { z } from 'zod'
import { photoKinds } from './tags'

export const photoViews = [
  'front',
  'angled',
  'back_or_side',
  'detail',
  'in_use',
  'group',
  'other'
] as const

export const packagingVisibility = ['clear', 'partial', 'absent'] as const

const readableText = z.array(z.string().trim().min(1).max(160)).max(16)

export const photoAppearanceSchema = z.strictObject({
  view: z.enum(photoViews),
  packaging: z.enum(packagingVisibility),
  packagingText: readableText,
  otherProducts: z.boolean()
})

export const catalogPhotoLabelSchema = photoAppearanceSchema.extend({
  version: z.literal(1),
  origin: z.enum(['model', 'review']),
  recordedAt: z.iso.datetime({ offset: true }),
  kind: z.enum(photoKinds),
  description: z.string().trim().min(1).max(200),
  promotionalWords: readableText,
  hasBadgesOrArrows: z.boolean(),
  hasWatermark: z.boolean(),
  blank: z.boolean()
})

export type CatalogPhotoLabel = z.infer<typeof catalogPhotoLabelSchema>

export function catalogPhotoLabel(value: unknown) {
  return catalogPhotoLabelSchema.safeParse(value).data ?? null
}

export function photoUse(label: CatalogPhotoLabel) {
  if (label.blank || label.packaging === 'absent' || label.kind === 'logo')
    return 'not_product_artwork'
  if (
    label.packaging === 'partial' ||
    label.otherProducts ||
    label.promotionalWords.length > 0 ||
    label.hasBadgesOrArrows ||
    label.hasWatermark ||
    label.kind === 'infographic' ||
    label.kind === 'banner'
  )
    return 'reference_only'
  return 'email_or_reference'
}

export const photoViewWords: Record<CatalogPhotoLabel['view'], string> = {
  front: 'Front view',
  angled: 'Angled view',
  back_or_side: 'Back or side view',
  detail: 'Detail',
  in_use: 'In use',
  group: 'Group shot',
  other: 'Other view'
}
