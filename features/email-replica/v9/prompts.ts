import { z } from 'zod'
import type { AgentDefinition } from '@/features/agents/runtime'
import type { AiImage } from '@/lib/providers/contracts'
import {
  artAnswer,
  buildAnswer,
  imageCheckAnswer,
  mapAnswer,
  photosAnswer,
  proofAnswer,
  reviewAnswer,
  sectionAnswer
} from './contracts'
import { v9Prompts } from './prompt-text'

export type ReferenceBundles = {
  reference_package: object
  brand_package?: object
  work_so_far: object
  task: object
}

export type V9PromptInput = {
  bundles: ReferenceBundles
  images: AiImage[]
}

const task = (input: V9PromptInput) => JSON.stringify(input.bundles)
const images = (input: V9PromptInput) => input.images
const version = '2026-12-17.v9.1'
const defaults = {
  task,
  images,
  reasoningEffort: 'low',
  maxOutputTokens: 16000,
  temperature: 0.2
} as const
const schema = (name: string, output: z.ZodType) => ({
  name,
  definition: z.toJSONSchema(output)
})

export const v9MapAgent = {
  ...defaults,
  name: 'reference-v9-map',
  version: version,
  purpose: 'plan',
  instructions: v9Prompts.map,
  schema: schema('email_map', mapAnswer),
  output: mapAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9SectionAgent = {
  ...defaults,
  name: 'reference-v9-section',
  version: version,
  purpose: 'plan',
  instructions: v9Prompts.section,
  schema: schema('section_map', sectionAnswer),
  output: sectionAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9ProofAgent = {
  ...defaults,
  name: 'reference-v9-proof',
  version: version,
  purpose: 'review',
  instructions: v9Prompts.proof,
  schema: schema('section_proof', proofAnswer),
  output: proofAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9PhotosAgent = {
  ...defaults,
  name: 'reference-v9-photos',
  version: version,
  purpose: 'plan',
  instructions: v9Prompts.photos,
  schema: schema('photo_assignments', photosAnswer),
  output: photosAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9ArtAgent = {
  ...defaults,
  name: 'reference-v9-art',
  version: version,
  purpose: 'plan',
  instructions: v9Prompts.art,
  schema: schema('art_direction', artAnswer),
  output: artAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9ImageCheckAgent = {
  ...defaults,
  name: 'reference-v9-image-check',
  version: version,
  purpose: 'review',
  instructions: v9Prompts.imageCheck,
  schema: schema('image_check', imageCheckAnswer),
  output: imageCheckAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9BuildAgent = {
  ...defaults,
  name: 'reference-v9-build',
  version: version,
  purpose: 'copy',
  instructions: v9Prompts.build,
  schema: schema('reference_email', buildAnswer),
  output: buildAnswer,
  maxOutputTokens: 24000
} satisfies AgentDefinition<V9PromptInput, unknown>

export const v9ReviewAgent = {
  ...defaults,
  name: 'reference-v9-review',
  version: version,
  purpose: 'review',
  instructions: v9Prompts.review,
  schema: schema('reference_review', reviewAnswer),
  output: reviewAnswer
} satisfies AgentDefinition<V9PromptInput, unknown>
