// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

const f = vi.hoisted(() => ({
  context: vi.fn(),
  rpc: vi.fn(),
  rows: vi.fn(),
  jobs: vi.fn(),
  signed: vi.fn(),
  redirect: vi.fn((to: string): never => {
    throw new Error(`redirect:${to}`)
  })
}))
vi.mock('server-only', () => ({}))
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }))
vi.mock('next/navigation', () => ({ redirect: f.redirect }))
vi.mock('@/features/auth/application/request-context', () => ({
  requireRequestContext: f.context
}))
const query = (read: () => unknown) => {
  const q = {
    select: () => q,
    eq: () => q,
    in: () => q,
    order: () => q,
    then: (done: (value: unknown) => unknown) =>
      Promise.resolve(read()).then(done)
  }
  return q
}
const service = {
  from: (table: string) =>
    query(table === 'platform_jobs' ? f.jobs : f.rows) as never,
  rpc: f.rpc,
  storage: { from: () => ({ createSignedUrls: f.signed }) }
}
vi.mock('@/lib/supabase/service', () => ({
  createServiceClient: () => service
}))

import { emptyCatalogLabels } from '@/features/admin-email-catalog/contracts'
import { packPictures } from '@/features/journey/pack-picks'
import { templates } from '@/features/journey/templates'
import { emailInShownPack } from './access'
import { addPackEmail, saveDesignPack, showDesignPack } from './actions'
import { adminPacks, designPack, publishedPacks } from './data'
import type { PackEmail } from './model'

const pack = '6c72ec90-a2ea-4a6d-b815-baac41120d01'
const id = (n: number) => `6c72ec90-a2ea-4a6d-b815-baac41120d1${n}`
const entry = (
  n: number,
  position: number,
  over: Record<string, unknown> = {},
  removed: string | null = null
) => ({
  position,
  removed_at: removed,
  admin_email_catalog: {
    id: id(n),
    source_key: `s${n}`,
    title: `Email ${n}.png`,
    kind: 'upload',
    labels: { ...emptyCatalogLabels, emailType: 'welcome' },
    source_path: `originals/${n}`,
    preview_path: `previews/${id(n)}.jpg`,
    source_data: { name: `Email ${n}.png` },
    created_by: pack,
    created_at: '2026-12-28T00:00:00Z',
    deleted_at: null,
    ...over
  }
})
const row = (...emails: ReturnType<typeof entry>[]) => ({
  data: [
    {
      id: pack,
      name: 'Soft',
      note: '',
      published: true,
      design_pack_emails: emails
    }
  ],
  error: null
})
const form = (fields: Record<string, string>) => {
  const data = new FormData()
  for (const [key, value] of Object.entries(fields)) data.set(key, value)
  return data
}

beforeEach(() => {
  vi.clearAllMocks()
  f.context.mockResolvedValue({
    kind: 'admin',
    adminRole: 'super_admin',
    userId: pack
  })
  f.rpc.mockResolvedValue({ data: pack, error: null })
  f.jobs.mockReturnValue({ data: [], error: null })
  f.signed.mockImplementation(async (paths: string[]) => ({
    data: paths.map((path) => ({ path, signedUrl: `https://s.test/${path}` }))
  }))
})

describe('design packs (PACK-001)', () => {
  it('shows owners only what they can use, in the admin’s order', async () => {
    f.rows.mockReturnValue(
      row(
        entry(1, 2),
        entry(2, 1),
        entry(3, 0, { labels: null, preview_path: null }),
        entry(4, 3, { deleted_at: '2026-12-28T00:00:00Z' }),
        entry(5, 4, {}, '2026-12-28T00:00:00Z'),
        entry(6, 5, {
          preview_path: null,
          source_data: { name: 'letter.pdf' }
        }),
        entry(7, 6, { preview_path: null, source_data: { name: 'a.html' } })
      )
    )
    const [shown] = await publishedPacks(service as never)
    expect(shown!.emails.map((e) => e.id)).toEqual([id(2), id(1), id(7)])
    expect(shown!.emails[0]!.thumb).toBe(`https://s.test/previews/${id(2)}.jpg`)
    expect(shown!.emails[2]).toMatchObject({
      thumb: null,
      htmlPreview: `/api/v1/design-packs?email=${id(7)}`
    })
    // Nothing about where the file is kept reaches the page.
    expect(JSON.stringify(shown)).not.toContain('originals/')
  })

  it('leaves out a pack with nothing to show, but a store keeps its own', async () => {
    f.rows.mockReturnValue(row())
    expect(await publishedPacks(service as never)).toEqual([])
    expect(await designPack(service as never, pack)).toMatchObject({
      name: 'Soft',
      emails: []
    })
    f.rows.mockReturnValue({ data: null, error: { code: 'x' } })
    await expect(publishedPacks(service as never)).rejects.toThrow()
  })

  it('tells the admin why an email is not shown', async () => {
    f.rows.mockReturnValue(
      row(
        entry(1, 0),
        entry(2, 1, { labels: null, preview_path: null }),
        entry(3, 2, { labels: null, preview_path: null }),
        entry(4, 3, { labels: { ...emptyCatalogLabels, isCopyBrief: true } })
      )
    )
    f.jobs.mockReturnValue({
      data: [{ subject_key: id(3), status: 'failed' }],
      error: null
    })
    const [mine] = await adminPacks(service as never)
    expect(mine!.ready).toBe(1)
    expect(mine!.emails.map((e) => e.problem)).toEqual([
      null,
      'GROS is reading this email',
      expect.stringContaining('Could not be read'),
      expect.stringContaining('Looks like a draft')
    ])
    expect(mine!.emails.map((e) => e.waiting)).toEqual([
      false,
      true,
      false,
      false
    ])
  })

  it('opens an email to stores only once its pack was shown', async () => {
    f.rows.mockReturnValue({
      data: [{ design_packs: { published_at: null } }],
      error: null
    })
    expect(await emailInShownPack(service, id(1))).toBe(false)
    f.rows.mockReturnValue({
      data: [{ design_packs: { published_at: '2026-12-28' } }],
      error: null
    })
    expect(await emailInShownPack(service, id(1))).toBe(true)
    f.rows.mockReturnValue({ data: null, error: { code: 'x' } })
    expect(await emailInShownPack(service, id(1))).toBe(false)
  })

  it('lets only a super admin change a pack', async () => {
    f.context.mockResolvedValue({ kind: 'admin', adminRole: 'admin' })
    for (const act of [saveDesignPack, addPackEmail, showDesignPack])
      expect((await act({}, form({ pack }))).error).toMatch(/super admin/)
    expect(f.rpc).not.toHaveBeenCalled()
  })

  it('makes a pack and opens it, and says why a change was refused', async () => {
    await expect(saveDesignPack({}, form({ name: ' Soft ' }))).rejects.toThrow(
      `redirect:/admin/design-packs/${pack}`
    )
    expect(f.rpc).toHaveBeenCalledWith('save_design_pack', {
      actor: pack,
      pack: null,
      pack_name: 'Soft',
      pack_note: ''
    })
    f.rpc.mockResolvedValue({ data: null, error: { code: '23505' } })
    expect((await saveDesignPack({}, form({ name: 'Soft' }))).error).toBe(
      'Another pack has this name.'
    )
    f.rpc.mockResolvedValue({ data: null, error: { code: '23514' } })
    expect((await addPackEmail({}, form({ pack, email: id(1) }))).error).toBe(
      'A pack holds at most 15 emails.'
    )
  })

  it('never shows stores a pack without a usable email', async () => {
    f.rows.mockReturnValue(row(entry(1, 0, { labels: null })))
    const show = () => showDesignPack({}, form({ pack, show: 'yes' }))
    expect((await show()).error).toMatch(/Add an email first/)
    expect(f.rpc).not.toHaveBeenCalled()
    f.rows.mockReturnValue(row(entry(1, 0)))
    expect((await show()).message).toBe('Store owners see this pack now.')
  })
})

describe('a pack’s emails on the flow templates', () => {
  const email = (key: string, emailType: string) =>
    ({ id: key, emailType, role: 'single', quality: 3 }) as PackEmail
  const of = (key: string) => templates.find((t) => t.key === key)!
  it('puts the emails that suit the flow first, and none on a text', () => {
    const emails = [
      email('sale', 'sale'),
      email('hi', 'welcome'),
      email('cart', 'abandoned_cart')
    ]
    expect(
      packPictures(of('welcome-text'), emails).map((e) => e?.id ?? null)
    ).toEqual(['hi', null, 'sale', null])
    // The same choice Build makes.
    expect(packPictures(of('cart'), emails).map((e) => e?.id)).toEqual([
      'cart',
      expect.any(String)
    ])
    expect(packPictures(of('cart'), [])).toEqual([null, null])
  })
})
