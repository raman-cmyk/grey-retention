import { z } from 'zod'
import { cloneBoxSchema } from './clone-quality'
import { measuredReferenceAnalysisSchema } from './clone-reference-analysis-schema'
import { nativeSectionPlanSchema } from './clone-native-build'
import { nativeTextSpecSchema, nativeInkFitSchema } from './clone-native-text'
const semantic = measuredReferenceAnalysisSchema.shape.elements.element
export const canonicalCloneProofElementSchema = z.strictObject({
  id: z.string(),
  memberIds: z.array(z.string()),
  sectionIndex: z.int(),
  box: cloneBoxSchema,
  role: semantic.shape.role,
  cornerStyle: semantic.shape.shape.shape.corner_style,
  fill: semantic.shape.shape.shape.fill,
  paintOrder: z.number(),
  rotation: z.number().nullable(),
  text: semantic.shape.text,
  ocrText: z.string(),
  fontSize: z.number().nullable(),
  colours: z.array(z.string()),
  shapeIds: z.array(z.string()),
  priceParts: z
    .object({ main: cloneBoxSchema, cents: cloneBoxSchema })
    .optional(),
  textDecoration: z.literal('STRIKETHROUGH').optional(),
  warnings: z.array(z.string())
})
/** Code-owned construction inputs, saved after strict planning/fit checks and before native writes. */
export const nativeCloneProofSchema = z.strictObject({
  sectionId: z.string(),
  index: z.int(),
  box: cloneBoxSchema,
  sourceDigest: z.string().regex(/^[a-f0-9]{64}$/),
  elements: z.array(canonicalCloneProofElementSchema).max(1500),
  plan: nativeSectionPlanSchema,
  specs: z.array(nativeTextSpecSchema).max(1500),
  fits: z.array(nativeInkFitSchema).max(1500),
  distinctiveDetails: z.array(z.string()),
  backgroundReference: z.string()
})
export type NativeCloneProof = z.infer<typeof nativeCloneProofSchema>
