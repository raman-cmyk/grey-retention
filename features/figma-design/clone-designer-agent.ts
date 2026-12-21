import type { AgentDefinition } from '@/features/agents/runtime'
import type { ClonePlanInput } from './clone-plan-agents'
import {
  nativeSectionPlanSchema,
  type NativeSectionPlan
} from './clone-native-build'
import { figmaDesignerInstructions } from './clone-pipeline-prompts'
import { cloneProviderSchema } from './clone-provider-schema'
export const measuredFigmaDesigner: AgentDefinition<
  ClonePlanInput,
  NativeSectionPlan
> = {
  name: 'figma-clone-measured-figma-designer',
  version: '2026-12-17.1',
  purpose: 'plan',
  usesBrandBook: true,
  instructions: figmaDesignerInstructions,
  instructionContext:
    'You see this actual reference crop. Return one fixed native construction operation per supplied canonical element. This tool adapter executes your operations through use_figma after validation, then captures the saved native section for independent review. Positions, sizes, fonts, colours, source paths and fitted words come exclusively from supplied measured inputs; never emit code or geometry. TEXT uses actual fitted mixed-style native text. IMAGE requires an approved owned asset. MEASURED_PATHS lists the supplied shape_ids, whose traced coordinates already include rotation. Use RECTANGLE or ELLIPSE only when the measured reference shape is that primitive. ICON uses a fixed local Facebook, Instagram, TikTok, YouTube, Pinterest or X vector only when the mapping supplies that platform and its verified owned URL; preserve that exact link. Unsupported icons and FLAG remain flagged. OCR fragments inside an icon are diagnostic glyphs, never live email words. Include every canonical element once, in paint order. Never use a source screenshot as artwork or silently omit anything. Links must come from the supplied owned destinations. List unsupported effects explicitly.',
  task: (i) => JSON.stringify(i.data),
  images: (i) => i.images,
  schema: {
    name: 'gros_measured_native_section',
    definition: cloneProviderSchema(nativeSectionPlanSchema.toJSONSchema())
  },
  output: nativeSectionPlanSchema,
  maxOutputTokens: 10000,
  temperature: 0,
  reasoningEffort: 'low'
}
