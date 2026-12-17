import { z } from 'zod'

const id = z.string().regex(/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,127}$/)
const text = z.string().trim().min(1)
const ordinal = z.int().positive()
const px = z.number().finite()
const positive = px.positive()
const score = z.number().min(0).max(100)
const hex = z.string().regex(/^#[a-fA-F0-9]{6}$/)
const details = z.record(z.string(), z.json())
const dimensions = z.object({ w: positive, h: positive })
const box = dimensions.extend({
  x: px,
  y: px,
  estimated: z.boolean().optional()
})

export const mapAnswer = z
  .looseObject({
    canvas_width_px: ordinal,
    total_height_px: positive,
    sections: z
      .array(
        z.looseObject({
          ordinal,
          top_px: px.nonnegative(),
          bottom_px: positive,
          name: text,
          summary: text
        })
      )
      .min(1),
    design_system: details,
    defining_details: z.array(text)
  })
  .superRefine((map, ctx) => {
    let y = 0
    for (const [index, section] of map.sections.entries()) {
      if (
        section.ordinal !== index + 1 ||
        section.top_px !== y ||
        section.bottom_px <= y
      ) {
        ctx.addIssue({
          code: 'custom',
          message:
            'Sections must have ordered ordinals and cover the canvas without gaps or overlaps.',
          path: ['sections', index]
        })
        return
      }
      y = section.bottom_px
    }
    if (y !== map.total_height_px)
      ctx.addIssue({
        code: 'custom',
        message: 'The last section must reach the bottom of the canvas.',
        path: ['sections']
      })
  })

const node = z.looseObject({
  id,
  kind: text,
  source: z.enum(['dom', 'ocr', 'pixel']),
  box_px: box,
  z: px.optional(),
  style: details,
  ref_text: z.string().optional(),
  vector_id: id.optional(),
  slot_id: id.optional(),
  get children() {
    return z.array(node).optional()
  }
})

export const sectionAnswer = z
  .looseObject({
    ordinal,
    canvas_width_px: ordinal,
    height_px: positive,
    defining_details: z.array(text),
    layers: z.array(z.looseObject({ id, kind: text, reach_px: box })),
    layout: z.looseObject({
      rows: z
        .array(
          z.looseObject({
            height_px: px.nonnegative(),
            cells: z.array(details)
          })
        )
        .min(1),
      overlays: z.array(details)
    }),
    nodes: z.array(node),
    image_slots: z.array(
      z.looseObject({
        slot_id: id,
        node_id: id,
        box_px: dimensions,
        design: details,
        reference_shows: text,
        needs: z.looseObject({ packshot: z.boolean() })
      })
    ),
    vectors: z.array(
      z.looseObject({ vector_id: id, box_px: dimensions, svg: text })
    ),
    unresolved: z.array(z.json())
  })
  .superRefine((section, ctx) => {
    if (
      Math.abs(
        section.layout.rows.reduce((h, row) => h + row.height_px, 0) -
          section.height_px
      ) > 0.01
    )
      ctx.addIssue({
        code: 'custom',
        message: 'Row heights must add up to the section height.',
        path: ['layout', 'rows']
      })
    const ids = new Set<string>()
    const visit = (elements: typeof section.nodes) => {
      for (const element of elements) {
        if (ids.has(element.id))
          ctx.addIssue({
            code: 'custom',
            message: 'Map node ids must be unique.',
            path: ['nodes']
          })
        ids.add(element.id)
        visit(element.children ?? [])
      }
    }
    visit(section.nodes)
    for (const layer of section.layers) {
      if (ids.has(layer.id))
        ctx.addIssue({
          code: 'custom',
          message: 'Layer ids must be unique.',
          path: ['layers']
        })
      ids.add(layer.id)
    }
    const slots = new Set<string>()
    for (const slot of section.image_slots) {
      if (slots.has(slot.slot_id) || !ids.has(slot.node_id))
        ctx.addIssue({
          code: 'custom',
          message: 'Image slots need unique ids and an existing node or layer.',
          path: ['image_slots']
        })
      slots.add(slot.slot_id)
    }
  })

export const proofAnswer = z
  .strictObject({
    clean: z.boolean(),
    changes: z.array(
      z.strictObject({
        target: text,
        field: text,
        from: z.json(),
        to: z.json(),
        why: text
      })
    ),
    ignored: z.array(text),
    section_map: sectionAnswer
  })
  .refine(
    (v) => !v.clean || (!v.changes.length && !v.section_map.unresolved.length),
    {
      message: 'A clean map cannot have pending changes or unresolved elements.'
    }
  )

export const photosAnswer = z.strictObject({
  assignments: z.array(
    z.looseObject({
      slot_id: id,
      decision: z.enum(['use', 'treatment', 'generate', 'css', 'rethink']),
      photo_id: id.nullable(),
      product_id: id.nullable(),
      treatment: z.string(),
      crop: box.extend({ note: z.string().optional() }).nullable(),
      score,
      why: text,
      gaps: z.string(),
      alternatives: z.array(
        z.looseObject({ photo_id: id, score, note: z.string() })
      )
    })
  ),
  product_swaps: z.array(z.json()),
  tag_corrections: z.array(z.json()),
  missing_photo_types: z.array(z.json())
})

export const artAnswer = z.strictObject({
  images: z.array(
    z
      .strictObject({
        slot_id: id,
        mode: z.enum([
          'generate',
          'edit_with_reference',
          'generate_prop',
          'skip_css'
        ]),
        reference_photo_ids: z.array(id),
        aspect_ratio: z.string().regex(/^\d+:\d+$/),
        prompt: z.string(),
        safe_area: z.string(),
        subject_size: z.string(),
        label_text: z.array(text),
        crop_plan: z.strictObject({
          slot_box_px: dimensions,
          zoom: positive,
          focal_point: z.strictObject({
            x: px.min(0).max(1),
            y: px.min(0).max(1)
          }),
          fade_edge: z
            .strictObject({
              edge: z.enum(['top', 'bottom', 'left', 'right']),
              to: hex,
              from_pct: score
            })
            .nullable(),
          note: z.string()
        }),
        must_not: z.array(text),
        check_after: z.array(text)
      })
      .refine(
        (v) =>
          v.mode !== 'edit_with_reference' ||
          (v.reference_photo_ids.length > 0 && v.label_text.length > 0),
        {
          message:
            'Product edits require a real photo and confirmed text for the label.'
        }
      )
  )
})

export const imageCheckAnswer = z
  .strictObject({
    pass: z.boolean(),
    problems: z.array(text),
    retry_instruction: z.string()
  })
  .refine(
    (v) =>
      v.pass
        ? !v.problems.length
        : v.problems.length > 0 && !!v.retry_instruction.trim(),
    {
      message: 'A failed image check requires problems and an edit instruction.'
    }
  )

export const buildAnswer = z.strictObject({
  subject: text.max(120),
  preview: text.max(200),
  sections: z
    .array(z.strictObject({ ordinal, purpose: text, html: text.max(30000) }))
    .min(1),
  bakes: z.array(
    z.strictObject({
      id,
      width_px: ordinal,
      height_px: ordinal,
      transparent: z.boolean(),
      html: text
    })
  ),
  limitations: z.array(text)
})

export const reviewAnswer = z.strictObject({
  pass: z.boolean(),
  overall_score: score,
  defining_details_check: z.array(
    z.strictObject({
      section: ordinal,
      detail: text,
      present: z.boolean(),
      note: z.string()
    })
  ),
  sections: z
    .array(
      z.strictObject({
        ordinal,
        score,
        issues: z.array(
          z.strictObject({
            severity: z.enum(['critical', 'major', 'minor']),
            target: text,
            reference: text,
            build: text,
            fix: text
          })
        )
      })
    )
    .min(1),
  asset_actions: z.array(
    z.looseObject({
      slot_id: id,
      action: z.enum(['rematch', 'regenerate', 'recrop']),
      instruction: text
    })
  ),
  content_flags: z.array(z.json()),
  product_audit: z.array(
    z.strictObject({
      surface: text,
      problems: z.array(text),
      claims: z.array(
        z.strictObject({
          product_id: id,
          quote: text,
          source: z.enum(['name', 'price', 'label']),
          evidence: text
        })
      )
    })
  )
})

export type V9Map = z.infer<typeof mapAnswer>
export type V9Section = z.infer<typeof sectionAnswer>
export type V9Proof = z.infer<typeof proofAnswer>
export type V9Photos = z.infer<typeof photosAnswer>
export type V9Art = z.infer<typeof artAnswer>
export type V9ImageCheck = z.infer<typeof imageCheckAnswer>
export type V9Build = z.infer<typeof buildAnswer>
export type V9Review = z.infer<typeof reviewAnswer>
