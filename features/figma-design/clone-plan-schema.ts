import { z } from 'zod'
import { cloneBoxSchema } from './clone-quality'
const id = z.string().min(1).max(150),
  hex = z.string().regex(/^#[a-fA-F0-9]{6}$/),
  section = z.int().nonnegative().max(100),
  nullable = z.string().max(1500).nullable()
export const measuredMappingSchema = z.strictObject({
  colour_map: z
    .array(
      z.strictObject({
        reference_hex: hex,
        brand_hex: hex,
        brand_role: id,
        derived: z.boolean(),
        section_index: section.nullable(),
        reason: z.string().max(1000)
      })
    )
    .max(300),
  font_map: z
    .array(
      z.strictObject({
        section_index: section,
        element_id: id,
        run_index: z.int().nonnegative().max(100),
        brand_font: z.string().min(1).max(100),
        weight: z.int().min(100).max(900),
        italic: z.boolean(),
        case: z.enum(['UPPER', 'lower', 'Title', 'Sentence', 'unchanged']),
        letter_spacing: z.number().min(-10).max(50),
        fallback_note: nullable
      })
    )
    .max(1500),
  sections: z
    .array(
      z.strictObject({
        reference_index: section,
        kept: z.boolean(),
        category: nullable,
        reason: z.string().max(1000)
      })
    )
    .min(1)
    .max(100),
  slots: z
    .array(
      z.strictObject({
        section_index: section,
        element_id: id,
        source: z.enum([
          'BRAND_ASSET',
          'GENERATE_SCENE',
          'GENERATE_STYLED_TILE',
          'ICON_SET',
          'BUILD_FROM_SHAPES'
        ]),
        asset_url: z.url().nullable(),
        fit: z.enum(['FIT', 'FILL']),
        focal_point: z
          .strictObject({
            x: z.number().min(0).max(1),
            y: z.number().min(0).max(1)
          })
          .nullable(),
        reason: z.string().max(1000)
      })
    )
    .max(1500),
  generation_requests: z
    .array(
      z.strictObject({
        request_id: id,
        section_index: section,
        element_id: id,
        type: z.enum(['scene', 'styled_tile']),
        size_px: z.strictObject({
          w: z.number().positive().max(2000),
          h: z.number().positive().max(4000)
        }),
        concept: z.string().max(3000),
        products: z
          .array(
            z.strictObject({
              product_id: id,
              cutout_url: z.url(),
              slot_index: z.int().nonnegative()
            })
          )
          .max(30),
        backdrop_hex: hex,
        props: z.string().max(2000),
        lighting: z.string().max(1000),
        style: z.string().max(1000)
      })
    )
    .max(80),
  icons: z
    .array(
      z.strictObject({
        section_index: section,
        element_id: id,
        icon: id,
        url: z.url()
      })
    )
    .max(100),
  logo: z
    .strictObject({
      section_index: section,
      element_id: id,
      asset_url: z.url()
    })
    .nullable(),
  offers: z
    .array(
      z.strictObject({
        section_index: section,
        element_id: id,
        action: z.enum(['replace_content_keep_design', 'remove_keep_shape']),
        value: z.string().max(2000),
        source_id: id
      })
    )
    .max(300),
  products: z
    .array(
      z.strictObject({
        section_index: section,
        element_ids: z.array(id).min(1).max(100),
        product_id: id,
        name: z.string().max(300),
        price: z.int().nonnegative(),
        compare_at: z.int().nonnegative().nullable()
      })
    )
    .max(100),
  gaps: z
    .array(
      z.strictObject({
        section_index: section,
        element_id: id,
        problem: z.string().min(1).max(1500)
      })
    )
    .max(1000)
})
export type MeasuredMapping = z.infer<typeof measuredMappingSchema>
/** These are proposals. Native measurement receipts, never model booleans, establish fit. */
export const measuredCopySchema = z.strictObject({
  message: z.string().max(1000),
  copy: z
    .array(
      z.strictObject({
        section_index: section,
        element_id: id,
        runs: z
          .array(z.strictObject({ text: z.string().min(1).max(5000) }))
          .min(1)
          .max(100),
        lines: z.array(z.string().max(5000)).min(1).max(100),
        measured: z.strictObject({
          line_count: z.int().positive(),
          height_px: z.number().nonnegative(),
          fits: z.boolean()
        }),
        source_ids: z.array(id).max(100)
      })
    )
    .max(1000),
  could_not_fit: z
    .array(
      z.strictObject({
        element_id: id,
        best_attempt: z.string().max(5000),
        problem: z.string().max(1500)
      })
    )
    .max(1000),
  subject_line: z.string().min(1).max(120),
  preview_text: z.string().max(200)
})
export type MeasuredCopy = z.infer<typeof measuredCopySchema>
export const nativeFitReceiptSchema = z.strictObject({
  section_index: section,
  element_id: id,
  text_digest: z.string().regex(/^[a-f0-9]{64}$/),
  font_digest: z.string().regex(/^[a-f0-9]{64}$/),
  box: cloneBoxSchema,
  line_count: z.int().nonnegative(),
  height_px: z.number().nonnegative(),
  width_px: z.number().nonnegative(),
  fits: z.boolean()
})
