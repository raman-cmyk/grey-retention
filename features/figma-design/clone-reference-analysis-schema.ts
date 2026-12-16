import { z } from 'zod'
import { cloneBoxSchema } from './clone-quality'
export const measuredReferenceRoles = [
  'logo',
  'nav_link',
  'eyebrow',
  'headline',
  'subheadline',
  'body',
  'price',
  'compare_at_price',
  'price_pill',
  'badge',
  'award_seal',
  'cta_button',
  'cta_text_link',
  'product_cutout',
  'styled_product_tile',
  'lifestyle_photo',
  'scene_artwork',
  'texture_background',
  'solid_background',
  'gradient_band',
  'ribbon_banner',
  'curve_divider',
  'divider_line',
  'connector_arrow',
  'info_tile',
  'icon_social',
  'icon_ui',
  'watermark_text',
  'footer_text',
  'decorative_shape',
  'other'
] as const
const id = z.string().min(1).max(120),
  hex = z.string().regex(/^#[a-fA-F0-9]{6}$/),
  label = z.string().max(1500)
const edge = z.strictObject({
  type: z.enum(['straight', 'curved', 'diagonal', 'torn', 'wavy']),
  path: id.nullable(),
  colour_above: hex.nullable(),
  colour_below: hex.nullable()
})
export const measuredReferenceAnalysisSchema = z.strictObject({
  section_index: z.int().nonnegative(),
  purpose: z.string().min(1).max(1000),
  background: z.strictObject({
    type: z.enum(['solid', 'gradient', 'image', 'texture', 'split']),
    colours: z.array(hex).max(12),
    gradient: id.nullable(),
    shared_with_header: z.boolean()
  }),
  edges: z.strictObject({ top: edge, bottom: edge }),
  elements: z
    .array(
      z.strictObject({
        id,
        role: z.enum(measuredReferenceRoles),
        group_id: id.nullable(),
        paint_order: z.int().nonnegative().max(2000),
        shape: z.strictObject({
          corner_style: z.enum([
            'square',
            'radius',
            'pill',
            'circle',
            'custom_path'
          ]),
          path: id.nullable(),
          fill: z.enum(['solid', 'gradient', 'image', 'none']),
          gradient: id.nullable(),
          border: label.nullable(),
          shadow: label.nullable()
        }),
        text: z
          .strictObject({
            case: z.enum(['UPPER', 'lower', 'Title', 'Sentence', 'unchanged']),
            align: z.enum(['left', 'center', 'right', 'justify']),
            line_count: z.int().positive().max(100),
            live: z.boolean(),
            runs: z
              .array(
                z.strictObject({
                  text: z.string().min(1).max(5000),
                  font_category: z.enum([
                    'serif',
                    'sans',
                    'condensed',
                    'script',
                    'slab',
                    'display'
                  ]),
                  weight: z.int().min(100).max(900),
                  italic: z.boolean(),
                  colour: hex,
                  word_ids: z.array(id).min(1).max(200)
                })
              )
              .min(1)
              .max(100)
          })
          .nullable(),
        image_slot: z
          .strictObject({
            role: z.enum(measuredReferenceRoles),
            aspect_ratio: z.number().positive(),
            crop_type: z.enum([
              'full_bleed',
              'contained',
              'cutout',
              'circle',
              'custom_path'
            ]),
            subject_coverage: z.number().min(0).max(1).nullable(),
            edge_clipped: z.boolean(),
            backdrop_colour: hex.nullable(),
            props: label,
            light_direction: label,
            camera_angle: label,
            painted_text_or_graphics: label
          })
          .nullable(),
        overlaps: z
          .array(
            z.strictObject({
              id,
              how: label,
              cover_pct: z.number().min(0).max(100)
            })
          )
          .max(100),
        rotation_deg: z.number().min(-180).max(180).nullable(),
        connector: z
          .strictObject({ path: id, from_id: id, to_id: id })
          .nullable()
      })
    )
    .max(1500),
  scene_briefs: z
    .array(
      z.strictObject({
        element_id: id,
        concept: z.string().min(1).max(1500),
        composition: label,
        product_slots: z
          .array(
            z.strictObject({
              element_id: id,
              bbox: cloneBoxSchema,
              rotation_deg: z.number().min(-180).max(180).nullable(),
              attachment: label
            })
          )
          .max(100),
        props: z
          .array(
            z.strictObject({ element_id: id.nullable(), description: label })
          )
          .max(100),
        backdrop: label,
        lighting: label,
        style: label
      })
    )
    .max(100),
  missed: z
    .array(
      z.strictObject({
        temp_id: id,
        role: z.enum(measuredReferenceRoles),
        bbox: cloneBoxSchema,
        measured: z.literal(false),
        why_missed: z.string().min(1).max(1500)
      })
    )
    .max(300),
  distinctive_details: z.array(z.string().min(1).max(1000)).min(1).max(100),
  unsupported: z
    .array(
      z.strictObject({
        element_id: id,
        effect: label,
        closest_supported_rebuild: label
      })
    )
    .max(100),
  confidence: z.number().min(0).max(1),
  notes_for_designer: z.string().max(300)
})
export type MeasuredReferenceAnalysis = z.infer<
  typeof measuredReferenceAnalysisSchema
>
