// @vitest-environment node
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
vi.mock('server-only', () => ({}))
import { figmaBackendEnabled, figmaWorkerAccess } from './runtime'
const token = 't'.repeat(64),
  hash = createHash('sha256').update(token).digest('hex')
function client(enabled = true) {
  const filters: unknown[][] = []
  const from = vi.fn((table: string) => {
    const q = {
      select: () => q,
      eq: (...a: unknown[]) => {
        filters.push(a)
        return q
      },
      maybeSingle: async () => ({
        data:
          table === 'figma_backend_settings'
            ? { enabled, worker_secret_hash: hash }
            : { enabled },
        error: null
      })
    }
    return q
  })
  return { db: { from } as unknown as SupabaseClient<Database>, from, filters }
}
afterEach(() => vi.unstubAllEnvs())
describe('MCP-only activation using existing server configuration', () => {
  it('activates only the selected tenant binding', async () => {
    vi.stubEnv('FIGMA_DESIGN_BACKEND', '')
    const c = client()
    expect(await figmaBackendEnabled(c.db, 'tenant')).toBe(true)
    expect(c.filters).toContainEqual(['tenant_id', 'tenant'])
    expect(await figmaBackendEnabled(client(false).db, 'other')).toBe(false)
  })
  it('requires the private worker secret, stored only as a hash', async () => {
    vi.stubEnv('FIGMA_DESIGN_BACKEND', '')
    vi.stubEnv('FIGMA_WORKER_SECRET', '')
    vi.stubEnv('CRON_SECRET', '')
    const c = client()
    expect(await figmaWorkerAccess('Bearer ' + token, c.db)).toBeNull()
    expect(await figmaWorkerAccess('Bearer ' + 'x'.repeat(64), c.db)).toBe(401)
    expect(await figmaWorkerAccess('Bearer ' + token, client(false).db)).toBe(
      401
    )
  })
  it('rejects missing or short headers without reading configuration', async () => {
    const c = client()
    expect(await figmaWorkerAccess(null, c.db)).toBe(401)
    expect(await figmaWorkerAccess('Bearer short', c.db)).toBe(401)
    expect(c.from).not.toHaveBeenCalled()
  })
  it('retains explicit environment activation and its disabled override', async () => {
    const c = client()
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'mcp')
    vi.stubEnv('FIGMA_WORKER_SECRET', token)
    expect(await figmaWorkerAccess('Bearer ' + token, null)).toBeNull()
    expect(await figmaBackendEnabled(c.db, 'tenant')).toBe(true)
    vi.stubEnv('FIGMA_DESIGN_BACKEND', 'off')
    expect(await figmaBackendEnabled(c.db, 'tenant')).toBe(false)
  })
})
