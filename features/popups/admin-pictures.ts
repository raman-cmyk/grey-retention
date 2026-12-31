import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { slimDocument } from './bare-document'
import { asksFirst } from './brand-values'
import { withVersions, type TemplateSummary } from './data'
import { kindOf } from './first-request'
import { libraryPreview } from './library-preview'

export type AdminTemplate = Pick<
  TemplateSummary,
  'id' | 'title' | 'category' | 'status'
> & {
  kind: ReturnType<typeof kindOf>
  /** The popup in a sample store's look; empty when it has no version. */
  picture: string
}

/** POP-LIB-100: every template with its picture, for the admin's library. */
export async function adminPictures(
  db: SupabaseClient<Database>,
  templates: TemplateSummary[]
): Promise<AdminTemplate[]> {
  const versions = new Map(
    (await withVersions(db, templates)).map((v) => [v.template.id, v.version])
  )
  return templates.map((t) => {
    const version = versions.get(t.id)
    return {
      id: t.id,
      title: t.title,
      category: t.category,
      status: t.status,
      kind: kindOf({ ...t, bestFor: t.description }),
      picture: version
        ? slimDocument(
            libraryPreview(version.compiled, null, { askFirst: asksFirst(t) })
          )
        : ''
    }
  })
}
