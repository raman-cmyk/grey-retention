import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

export const crawlSchema = z.object({
  id: z.uuid(),
  status: z.enum(['running', 'paused', 'completed']),
  error: z.string().nullable(),
  updatedAt: z.string(),
  total: z.number().int().nonnegative(),
  done: z.number().int().nonnegative(),
  failed: z.number().int().nonnegative(),
  skipped: z.number().int().nonnegative(),
  layouts: z.number().int().nonnegative(),
  newLayouts: z.number().int().nonnegative()
})
export type LibraryCrawl = z.infer<typeof crawlSchema>
export const crawlCommand = z.enum(['start', 'pause', 'resume', 'wake'])
// Local overlay until generated database types include the additive migration.
export async function libraryCommand(
  db: SupabaseClient<Database>,
  fn: string,
  args: Record<string, unknown> = {}
) {
  const rpc = db.rpc.bind(db) as (
    fn: string,
    args: Record<string, unknown>
  ) => PromiseLike<{
    data: unknown
    error: { code?: string; message?: string } | null
  }>
  const result = await rpc(fn, args)
  if (result.error) throw result.error
  return result.data
}
