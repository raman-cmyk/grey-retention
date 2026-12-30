import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { untyped } from '@/features/popups/data'
import { logger } from '@/lib/logger'
import type { Database } from '@/lib/supabase/database.types'
import {
  storeTemplates,
  templateLibrary,
  type FlowTemplate,
  type LibraryTemplate,
  type SavedTemplate
} from './template-library'
import { templates } from './templates'

type Db = SupabaseClient<Database>

/** Every template with what super admins saved. Throws when unreadable. */
export async function readTemplateLibrary(db: Db): Promise<LibraryTemplate[]> {
  const [saved, order] = await Promise.all([
    untyped(db).from('flow_templates').select('key,card,revision'),
    untyped(db).from('flow_template_order').select('keys').maybeSingle()
  ])
  if (saved.error) throw saved.error
  if (order.error) throw order.error
  const keys = (order.data as { keys?: unknown } | null)?.keys
  return templateLibrary(
    (saved.data ?? []) as unknown as SavedTemplate[],
    Array.isArray(keys) ? keys.filter((k) => typeof k === 'string') : []
  )
}

/**
 * The templates one store sees in Add new flow. When what admins saved
 * cannot be read, GROS's originals show: this never stops the Flows page.
 */
export async function readTemplates(db: Db | null): Promise<FlowTemplate[]> {
  if (!db || process.env.AUTH_MODE === 'demo') return templates
  try {
    return storeTemplates(await readTemplateLibrary(db))
  } catch (error) {
    logger.warn('Flow templates unreadable', {
      code: String((error as { code?: unknown })?.code ?? 'unknown')
    })
    return templates
  }
}
