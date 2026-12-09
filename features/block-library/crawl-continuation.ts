import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'

type CrawlDatabase = Database & {
  public: {
    Tables: {
      library_crawl_runs: {
        Row: { id: string; status: string; lease_until: string | null }
        Insert: never
        Update: never
        Relationships: []
      }
    }
  }
}

/** Continue active work without an always-on Actions workflow. The next
 * request acknowledges immediately and gets its own bounded after() budget.
 * The existing scheduler and signed-in Wake recover an interrupted chain. */
export async function continueLibraryCrawl(db: SupabaseClient<Database>) {
  const secret = process.env.CRON_SECRET?.trim()
  if (!secret || secret.length < 32) return false
  const { data, error } = await (db as unknown as SupabaseClient<CrawlDatabase>)
    .from('library_crawl_runs')
    .select('id,lease_until')
    .eq('status', 'running')
    .limit(1)
    .maybeSingle()
  if (
    error ||
    !data ||
    (data.lease_until && Date.parse(data.lease_until) > Date.now())
  )
    return false
  // The configured app origin is trusted server configuration. Never derive
  // a destination for this credential from a request's Host/Forwarded headers.
  try {
    const root = new URL(
      process.env.NEXT_PUBLIC_APP_URL || 'https://grey-retention-app.vercel.app'
    )
    if (
      root.username ||
      root.password ||
      (root.protocol !== 'https:' &&
        !(
          root.protocol === 'http:' &&
          ['localhost', '127.0.0.1'].includes(root.hostname)
        ))
    )
      return false
    const response = await fetch(new URL('/api/internal/library-crawl', root), {
      headers: { authorization: `Bearer ${secret}` },
      redirect: 'error',
      signal: AbortSignal.timeout(6000)
    })
    return response.ok
  } catch {
    return false
  }
}
