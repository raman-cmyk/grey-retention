import { z } from 'zod'

const severity = z.enum(['critical', 'major', 'minor'])
export const baselineSectionReviewSchema = z.strictObject({
  section_index: z.int().nonnegative(),
  first_impression: z.string().min(1).max(1000),
  detail_checklist: z
    .array(
      z.strictObject({
        detail: z.string().min(1).max(500),
        status: z.enum(['PRESENT', 'WEAKENED', 'MISSING']),
        evidence: z.string().min(1).max(1000)
      })
    )
    .max(100),
  verdict: z.enum(['PASS', 'FAIL']),
  defects: z
    .array(
      z.strictObject({
        id: z.string().min(1).max(120),
        element_id: z.string().max(120).nullable(),
        layer_id: z.string().max(120).nullable(),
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
          'image_scale',
          'scene',
          'connector',
          'icon',
          'colour_area',
          'detail_lost',
          'other'
        ]),
        severity,
        evidence: z.string().min(1).max(1500),
        expected: z.string().max(1000),
        actual: z.string().max(1000)
      })
    )
    .max(200),
  expected_differences_seen: z.array(z.string().max(1000)).max(100)
})
export const baselineWholeReviewSchema = z.strictObject({
  same_design: z.enum(['YES', 'NO']),
  verdict: z.enum(['PASS', 'FAIL']),
  issues: z
    .array(
      z.strictObject({
        section_index: z.int().nonnegative(),
        issue: z.string().min(1).max(1500),
        severity
      })
    )
    .max(150)
})
