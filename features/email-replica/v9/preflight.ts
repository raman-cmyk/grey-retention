import { z } from 'zod'
import type { AiImage } from '@/lib/providers/contracts'
import type { V9Reference } from './run'

const text = z.string().trim().min(1)
const url = z.url({ protocol: /^https$/ })
// The font face shape the retired design studio's sections used.
const fontFace = z.strictObject({
  family: text,
  url,
  weight: z.number().optional(),
  italic: z.boolean().optional()
})
const brandFont = z.strictObject({
  role: text,
  value: text,
  files: z.array(fontFace).optional()
})
const product = z.strictObject({
  id: text,
  name: text,
  url,
  price: text,
  photos: z.tuple([url]),
  photo_sha256: z.string().regex(/^[a-f0-9]{64}$/),
  label_text: z.array(text).min(1)
})
const brandSchema = z.looseObject({
  fonts: z.array(brandFont).min(1, 'brand fonts missing'),
  palette: z
    .array(
      z.strictObject({ role: text, hex: z.string().regex(/^#[\da-f]{6}$/i) })
    )
    .min(1, 'brand colours missing'),
  logos: z.strictObject({ light_background: url, dark_background: url }),
  products: z.array(product).min(1),
  photos: z.array(
    z.looseObject({
      id: text,
      url,
      kind: text,
      text: text,
      people: text,
      background: text,
      product_id: text.nullable().optional(),
      crop: z.enum(['whole', 'any']),
      aspect: z.number().positive()
    })
  ),
  pages: z.array(url).min(1),
  approved_offers: z.array(z.json()),
  colour_rules: z.array(text)
})

export type V9Product = z.infer<typeof product>

export type V9Brand = {
  evidence: z.input<typeof brandSchema>
  images: AiImage[]
}
export type V9Task = {
  brief: string
  featured_products: string[]
  omit_prices?: true
  colour_mode: 'brand' | 'reference'
  canvas_width_px: number
}

export function checkV9Inputs(
  reference: V9Reference,
  brand: V9Brand,
  task: V9Task
) {
  if (!task.brief.trim()) throw new Error('Campaign brief missing.')
  if (task.colour_mode !== 'brand' && task.colour_mode !== 'reference')
    throw new Error('Campaign colour mode missing.')
  if (
    !['html', 'image'].includes(reference.reference_type) ||
    !Number.isFinite(reference.capture_scale) ||
    reference.capture_scale <= 0 ||
    !reference.images.length
  )
    throw new Error('Reference type, screenshot or capture scale missing.')
  if (
    !Number.isInteger(task.canvas_width_px) ||
    task.canvas_width_px <= 0 ||
    task.canvas_width_px !== reference.canvas_width_px ||
    !Number.isFinite(reference.total_height_px) ||
    reference.total_height_px <= 0
  )
    throw new Error(
      'Campaign canvas width does not match a valid reference capture.'
    )
  const parsed = brandSchema.safeParse(brand.evidence)
  if (!parsed.success)
    throw new Error(
      parsed.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('\n')
    )
  if (
    !task.featured_products.length ||
    parsed.data.products.length !== task.featured_products.length ||
    new Set(task.featured_products).size !== task.featured_products.length ||
    task.featured_products.some(
      (id, index) => parsed.data.products[index]?.id !== id
    )
  )
    throw new Error('Select the campaign’s featured products in order.')
}
