import { z } from 'zod'
import {
  geminiModels,
  isGeminiModel,
  type GeminiModel
} from '@/lib/providers/gemini-pricing'

/**
 * PHOTO-TAG-001 (owner request, 15 Dec 2026): the platform admin chooses
 * which priced model, and how much thinking, each design step uses. Every
 * step looks at pictures, so only Gemini models (whose adapter sends
 * pictures) can be chosen. A saved choice that is no longer in the price
 * table falls back to the step's default, so a removed model never runs.
 */
export const designSteps = [
  'reference_design',
  'reference_repair',
  'design_inspector',
  'photo_tagger'
] as const
export type DesignStep = (typeof designSteps)[number]

export const designReasoning = ['none', 'low', 'medium', 'high'] as const
export type DesignReasoning = (typeof designReasoning)[number]

export type DesignChoice = {
  model: GeminiModel
  reasoning: DesignReasoning
  /** Where the choice came from, for the admin page. */
  source: 'admin' | 'setting' | 'default'
}

/**
 * The defaults: the strongest balanced model for the design itself, the
 * same model thinking less for its one correction, a cheaper model to look
 * at the finished phone render, and the cheapest model to tag photos.
 */
export const designStepDefaults: Record<
  DesignStep,
  { model: GeminiModel; reasoning: DesignReasoning }
> = {
  reference_design: { model: 'gemini-4-neon', reasoning: 'high' },
  reference_repair: { model: 'gemini-4-neon', reasoning: 'medium' },
  design_inspector: { model: 'gemini-4-hydrogen', reasoning: 'medium' },
  photo_tagger: { model: 'gemini-3.5-flash-lite', reasoning: 'none' }
}

/** What each step does, in the owner's words, for the admin page. */
export const designStepWords: Record<
  DesignStep,
  { label: string; does: string }
> = {
  reference_design: {
    label: 'Design builder',
    does: 'Builds the email from the chosen reference design.'
  },
  reference_repair: {
    label: 'Design correction',
    does: 'Fixes what the checks found, once.'
  },
  design_inspector: {
    label: 'Design inspector',
    does: 'Looks at the finished phone version for cut-off words and wrong photos.'
  },
  photo_tagger: {
    label: 'Photo tagger',
    does: 'Looks at every brand photo once and labels it.'
  }
}

export const reasoningWords: Record<DesignReasoning, string> = {
  none: 'No thinking',
  low: 'Low',
  medium: 'Medium',
  high: 'High'
}

/** Every model the admin may choose, with its price per million tokens. */
export function designModelOptions() {
  return (Object.keys(geminiModels) as GeminiModel[]).map((model) => ({
    model,
    inputPerMillion: geminiModels[model].input / 1_000_000,
    outputPerMillion: geminiModels[model].output / 1_000_000
  }))
}

const savedRow = z.object({
  step: z.enum(designSteps),
  model: z.string(),
  reasoning: z.enum(designReasoning)
})

/**
 * The effective choice for every step: the admin's saved choice, else a
 * deployment setting (`GEMINI_REPLICA_MODEL` and `GEMINI_REPLICA_REPAIR_MODEL`
 * for the design builder and its correction), else the default. Unknown or
 * unpriced values are ignored. Pure, for tests.
 */
export function resolveDesignChoices(
  rows: readonly unknown[],
  env: NodeJS.ProcessEnv = process.env
): Record<DesignStep, DesignChoice> {
  const saved = new Map<
    DesignStep,
    { model: GeminiModel; reasoning: DesignReasoning }
  >()
  for (const row of rows) {
    const parsed = savedRow.safeParse(row)
    if (parsed.success && isGeminiModel(parsed.data.model))
      saved.set(parsed.data.step, {
        model: parsed.data.model,
        reasoning: parsed.data.reasoning
      })
  }
  const setting: Partial<Record<DesignStep, string | undefined>> = {
    reference_design: env.GEMINI_REPLICA_MODEL?.trim(),
    reference_repair:
      env.GEMINI_REPLICA_REPAIR_MODEL?.trim() ||
      env.GEMINI_REPLICA_MODEL?.trim()
  }
  const out = {} as Record<DesignStep, DesignChoice>
  for (const step of designSteps) {
    const admin = saved.get(step)
    const fromSetting = setting[step]
    out[step] = admin
      ? { ...admin, source: 'admin' }
      : fromSetting && isGeminiModel(fromSetting)
        ? {
            model: fromSetting,
            reasoning: designStepDefaults[step].reasoning,
            source: 'setting'
          }
        : { ...designStepDefaults[step], source: 'default' }
  }
  return out
}

/** The database rows, read by a job (service role). */
type ChoiceDb = {
  from: (table: 'ai_step_models') => {
    select: (columns: string) => PromiseLike<{
      data: unknown[] | null
      error: { code?: string } | null
    }>
  }
}

/**
 * The effective choices, read with the service role. A failed read uses
 * the deployment settings and defaults (the step still runs, and a saved
 * choice is used again on the next read).
 */
export async function readDesignChoices(
  db: unknown,
  env: NodeJS.ProcessEnv = process.env
): Promise<Record<DesignStep, DesignChoice>> {
  try {
    const { data, error } = await (db as ChoiceDb)
      .from('ai_step_models')
      .select('step,model,reasoning')
    return resolveDesignChoices(error ? [] : (data ?? []), env)
  } catch {
    return resolveDesignChoices([], env)
  }
}
