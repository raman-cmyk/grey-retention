// @vitest-environment node
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { ClientDesignDb, DesignJob } from './store'
import { stealEmailDesignSkill } from './skill-review'

vi.mock('server-only', () => ({}))
const f = vi.hoisted(() => ({ generate: vi.fn(), save: vi.fn() }))
vi.mock('@/features/email-replica/v9/nano-banana', () => ({
  generateV9Image: f.generate
}))
vi.mock('@/features/ai/budget-ledger', () => ({
  SupabaseBudgetLedger: class {}
}))
vi.mock('./assets', () => ({ saveClientAsset: f.save }))

import { generateClientBackground } from './background'

const actor = { tenant_id: 'fixture-store', actor_id: 'fixture-owner' }
const job = {
  id: '00000000-0000-4000-8000-000000000061',
  playbook: { skill_pack: stealEmailDesignSkill.prompt_pack_sha256 }
} as DesignJob
const run = (
  skill_revision: string = stealEmailDesignSkill.prompt_pack_sha256
) =>
  generateClientBackground(
    {} as ClientDesignDb,
    actor,
    job,
    'https://gros.example',
    {
      prompt:
        'Soft warm cream texture with curved folds, top lit from the left.',
      aspect_ratio: '4:3',
      skill_entry_sha256: stealEmailDesignSkill.entry_sha256,
      skill_revision
    }
  )

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('GEMINI_API_KEY', 'fixture-only')
  vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_TENANTS', '')
})
afterEach(() => vi.unstubAllEnvs())

describe('GROS Gemini visual step', () => {
  it('keeps paid generation off without a workspace enablement or with a different skill revision', async () => {
    await expect(run()).rejects.toThrow('unavailable')
    vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_TENANTS', actor.tenant_id)
    await expect(run('a changed revision')).rejects.toThrow('installed Steal')
    expect(f.generate).not.toHaveBeenCalled()
  })

  it('uses a stable budget operation and generates only backdrop pixels, without reference or product photos', async () => {
    vi.stubEnv('GROS_CLIENT_DESIGN_GEMINI_TENANTS', actor.tenant_id)
    const png = await sharp({
      create: { width: 20, height: 20, channels: 3, background: '#ffddbb' }
    })
      .png()
      .toBuffer()
    f.generate.mockResolvedValue({ image: { base64: png.toString('base64') } })
    f.save.mockImplementationOnce(
      async (_db, _actor, _job, _origin, source) => {
        const asset = await sharp(await source.read()).metadata()
        expect(asset.format).toBe('jpeg')
        return { asset_id: 'hero', url: 'https://gros.example/asset/hero' }
      }
    )
    await run()
    expect(f.generate).toHaveBeenCalledOnce()
    expect(f.generate).toHaveBeenCalledWith(
      expect.objectContaining({
        group: { kind: 'reference-email', id: job.id },
        operationId: `ai:client-design:gemini-background:${job.id}`,
        owned: new Map(),
        art: expect.objectContaining({
          reference_photo_ids: [],
          label_text: []
        })
      }),
      expect.any(Object)
    )
  })
})
