import 'server-only'
import { aiSetup } from '@/features/ai/setup'
import { isGeminiModel, type AiPurpose } from '@/lib/providers/gemini-pricing'
import type { DesignChoice } from './design-models'

/**
 * PHOTO-TAG-001: the environment one design step runs with: every Gemini
 * tier set to the step's chosen model, so a prompt's purpose edit cannot
 * move the step to another model. Missing, invalid, fake and explicitly
 * selected second-provider settings are returned unchanged (the call then
 * says why it cannot run, as before).
 */
export function stepProviderEnv(
  purpose: AiPurpose,
  choice: { model: DesignChoice['model'] | string },
  env: NodeJS.ProcessEnv = process.env
): NodeJS.ProcessEnv {
  // ADM-EMAIL-CATALOG-002: labelling prefers Haiku, but a label step whose
  // admin choice is a Gemini model (the photo tagger) keeps that model.
  if (
    purpose === 'label' &&
    isGeminiModel(choice.model) &&
    aiSetup(purpose, env).provider === 'anthropic'
  )
    env = { ...env, AI_LABEL_PROVIDER: 'gemini' }
  const setup = aiSetup(purpose, env)
  if (!setup.ready || setup.provider !== 'gemini') return env
  return {
    ...env,
    GEMINI_LABEL_MODEL: choice.model,
    GEMINI_COPY_MODEL: choice.model,
    GEMINI_PLAN_MODEL: choice.model,
    GEMINI_REVIEW_MODEL: choice.model
  }
}
