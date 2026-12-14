import 'server-only'
import { createClient } from '@/lib/supabase/server'
import {
  resolveDesignChoices,
  type DesignChoice,
  type DesignStep
} from '@/features/ai/design-models'

/** PHOTO-TAG-001: what the admin page shows about the design models. */
export type DesignModelSettings = {
  choices: Record<DesignStep, DesignChoice>
  allowanceMicro: number
}

/**
 * The saved choices and the design allowance, read with the admin's own
 * session (the database checks the admin). Null when they cannot be read.
 */
export async function readDesignModelSettings(
  env: NodeJS.ProcessEnv = process.env
): Promise<DesignModelSettings | null> {
  try {
    const db = await createClient()
    if (!db) return null
    const { data, error } = await (
      db.rpc.bind(db) as unknown as (
        fn: string
      ) => PromiseLike<{ data: unknown; error: unknown }>
    )('admin_ai_design_settings')
    if (error || !data || typeof data !== 'object') return null
    const value = data as { allowanceMicro?: unknown; steps?: unknown }
    return {
      choices: resolveDesignChoices(
        Array.isArray(value.steps) ? value.steps : [],
        env
      ),
      allowanceMicro: Number(value.allowanceMicro) || 3_000_000
    }
  } catch {
    return null
  }
}
