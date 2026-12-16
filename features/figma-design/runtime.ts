import 'server-only'
import { createHash, timingSafeEqual } from 'node:crypto'
import { z } from 'zod'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import { figmaDesignEnabled, figmaWorkspaces } from './jobs'
import { cronAuthorized } from '@/features/cron/gate'
const configSchema = z.object({
  enabled: z.boolean(),
  worker_secret_hash: z.string().regex(/^[a-f0-9]{64}$/)
})
export async function figmaBackendEnabled(
  db: SupabaseClient<Database>,
  tenantId: string
) {
  if (process.env.FIGMA_DESIGN_BACKEND) return figmaDesignEnabled()
  try {
    const r = await figmaWorkspaces(db)
      .select('enabled')
      .eq('tenant_id', tenantId)
      .maybeSingle()
    return !r.error && r.data?.enabled === true
  } catch {
    return false
  }
}
export async function storedWorkerConfig(db: SupabaseClient<Database>) {
  const client = db as unknown as {
    from: (table: 'figma_backend_settings') => {
      select: (fields: string) => {
        eq: (
          key: string,
          value: boolean
        ) => {
          maybeSingle: () => PromiseLike<{ data: unknown; error: unknown }>
        }
      }
    }
  }
  const r = await client
    .from('figma_backend_settings')
    .select('enabled,worker_secret_hash')
    .eq('id', true)
    .maybeSingle()
  if (r.error) throw Error('Figma worker configuration unavailable')
  return configSchema.safeParse(r.data).data ?? null
}
export async function figmaWorkerAccess(
  auth: string | null,
  db: SupabaseClient<Database> | null
) {
  const envSecret = process.env.FIGMA_WORKER_SECRET ?? process.env.CRON_SECRET
  const envAuthorized = cronAuthorized(auth, envSecret)
  if (envAuthorized && figmaDesignEnabled()) return null
  if (!auth || !/^Bearer [^\s]{32,512}$/.test(auth)) return 401
  if (!db) return envAuthorized ? 503 : 401
  const config = await storedWorkerConfig(db)
  if (!config?.enabled) return envAuthorized ? 503 : 401
  const hash = createHash('sha256').update(auth.slice(7)).digest()
  return timingSafeEqual(hash, Buffer.from(config.worker_secret_hash, 'hex'))
    ? null
    : 401
}
