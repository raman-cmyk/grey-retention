// @vitest-environment node
import { describe, it, expect, vi } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Database } from '@/lib/supabase/database.types'
import type { ClientRequestContext } from '@/features/auth/domain/types'
vi.mock('server-only', () => ({}))
import { readBrandArchive } from './archive-source'
const context: ClientRequestContext = {
  kind: 'client',
  tenantId: '11111111-1111-4111-8111-111111111111',
  userId: '22222222-2222-4222-8222-222222222222',
  tenantRole: 'owner',
  tenantName: 'Fixture',
  tenantSlug: 'fixture',
  timezone: 'UTC'
}
describe('complete authenticated archive source', () => {
  it('reads beyond the first page and includes non-featured products plus every finished cutout', async () => {
    const products = Array.from({ length: 501 }, (_, i) => ({
      id: 'product-' + i,
      // ONB-202: the second one is an add-on.
      title: i === 1 ? 'Package Protection' : 'Item ' + i,
      image_url: 'https://brand.example/p' + i + '.jpg',
      url: 'https://brand.example/item/' + i,
      price_minor: 1000,
      currency: 'USD',
      featurable: i < 2,
      retired_at: null
    }))
    const photos = Array.from({ length: 501 }, (_, i) => ({
      id: 'photo-' + i,
      url: 'https://brand.example/photo' + i + '.jpg',
      kind: 'lifestyle',
      alt: 'Photo ' + i,
      page: null,
      source: 'owner',
      position: i
    }))
    const cuts = [0, 1].map((i) => ({
      id: 'cutout-' + i,
      product_id: 'product-' + i,
      source_url: products[i].image_url,
      path: 'private/' + i + '.png',
      width: 600,
      height: 600
    }))
    const tables: Record<string, Record<string, unknown>[]> = {
      products,
      brand_photos: photos,
      product_cutouts: cuts,
      brand_profiles: [{ brand_name: 'Fixture' }],
      brand_logos: [
        { on_light: 'https://brand.example/logo.png', on_dark: null }
      ]
    }
    const ranges: string[] = [],
      from = vi.fn((table: string) => {
        const records = tables[table] ?? []
        const builder = {
          select: () => builder,
          eq: () => builder,
          not: () => builder,
          order: () => builder,
          range: async (start: number, end: number) => {
            ranges.push(table + ':' + start)
            return { data: records.slice(start, end + 1), error: null }
          },
          maybeSingle: async () => ({ data: records[0] ?? null, error: null }),
          then: (resolve: (v: unknown) => unknown) =>
            Promise.resolve({ data: records, error: null }).then(resolve)
        }
        return builder
      })
    const sign = vi.fn(async (paths: string[]) => ({
      data: paths.map((path) => ({
        path,
        signedUrl: 'https://project.supabase.co/storage/v1/object/sign/' + path,
        error: null
      })),
      error: null
    }))
    const db = {
      from,
      storage: { from: () => ({ createSignedUrls: sign }) }
    } as unknown as SupabaseClient<Database>
    const result = await readBrandArchive(db, context)
    expect(result.assets).toHaveLength(1005)
    expect(result.assets.find((a) => a.id === 'product-500')?.active).toBe(true)
    expect(result.assets.find((a) => a.id === 'photo-500')).toBeDefined()
    expect(result.assets.filter((a) => a.kind === 'cutout')).toHaveLength(2)
    // The add-on stays in the archive, and no design may use it.
    const active = (id: string) =>
      result.assets.find((a) => a.id === id)?.active
    expect(active('product-0')).toBe(true)
    expect(active('cutout-0')).toBe(true)
    expect(active('product-1')).toBe(false)
    expect(active('cutout-1')).toBe(false)
    expect(
      (result.knowledge.catalog as { id: string; featurable: boolean }[])
        .slice(0, 2)
        .map((p) => p.featurable)
    ).toEqual([true, false])
    expect(ranges).toContain('products:500')
    expect(ranges).toContain('brand_photos:500')
    expect(sign).toHaveBeenCalledTimes(1)
    for (const [name] of from.mock.calls)
      expect(name).not.toMatch(/customer|order|integration/)
  })
  it('refuses staff before querying source tables', async () => {
    const from = vi.fn(),
      db = { from } as unknown as SupabaseClient<Database>
    await expect(
      readBrandArchive(db, { ...context, tenantRole: 'staff' })
    ).rejects.toThrow('brand_editor_required')
    expect(from).not.toHaveBeenCalled()
  })
})
