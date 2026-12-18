import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { clientDesignTools } from './engine'
import type { ClientDesignDb } from './store'

const jobId = '4828aef0-7c08-41e1-a1f2-34f4aca2f659'
const lease = 'a8a49bd2-73a1-4767-9fae-0166f6b1f8c1'
const actor = { id: 'connection', actor_id: 'owner', tenant_id: 'tenant' }

function connector(row: object | null) {
  const query = {
    select: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    maybeSingle: vi.fn().mockResolvedValue({ data: row, error: null })
  }
  const from = vi.fn().mockReturnValue(query)
  return {
    query,
    from,
    tools: clientDesignTools(
      { from } as unknown as ClientDesignDb,
      actor,
      'https://gros.example'
    )
  }
}

describe('campaign and photo MCP tools require a fresh tenant-scoped claim', () => {
  for (const tool of [
    'get_campaign_context',
    'list_brand_photos',
    'open_brand_photo'
  ] as const) {
    const args = {
      job_id: jobId,
      lease_token: lease,
      ...(tool === 'open_brand_photo' ? { photo_id: 'a'.repeat(64) } : {})
    }
    it(tool + ' cannot open another workspace’s job', async () => {
      const client = connector(null)
      await expect(client.tools[tool].call(args)).rejects.toThrow(
        'job is unavailable'
      )
      expect(client.query.eq.mock.calls).toEqual([
        ['tenant_id', actor.tenant_id],
        ['id', jobId]
      ])
      expect(client.from.mock.calls).toEqual([['client_design_jobs']])
    })
    it(
      tool +
        ' rejects a job leased to another user before reading any evidence',
      async () => {
        const client = connector({
          worker: 'other-owner',
          lease,
          status: 'claimed',
          lease_until: '2099-12-18T00:00:00Z'
        })
        await expect(client.tools[tool].call(args)).rejects.toThrow(
          'Claim this design job'
        )
        expect(client.from.mock.calls).toEqual([['client_design_jobs']])
      }
    )
  }
})
