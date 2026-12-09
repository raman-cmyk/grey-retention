// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const discovery = vi.hoisted(() => vi.fn())
vi.mock('./privacy-discovery', () => ({ discoverPrivacyUrl: discovery }))
import { brandPrivacyUrl } from './privacy'
beforeEach(() => discovery.mockReset().mockResolvedValue(null))

type Db = Parameters<typeof brandPrivacyUrl>[0]
const domain = 'store.example'
type Source = { data: unknown; error: { code: string } | null }

function database(over: Record<string, Source> = {}) {
  const scopes: { table: string; field: string; value: unknown }[] = []
  const sources: Record<string, Source> = {
    delivery_policies: { data: null, error: null },
    brand_privacy_links: { data: null, error: null },
    brand_findings: { data: [], error: null },
    ...over
  }
  const db = {
    from(table: string) {
      const chain = {
        select: () => chain,
        eq: (field: string, value: unknown) => {
          scopes.push({ table, field, value })
          return chain
        },
        is: () => chain,
        order: () => chain,
        maybeSingle: async () => sources[table],
        limit: async () => sources[table]
      }
      return chain
    }
  } as unknown as Db
  return { db, scopes }
}
const source = (data: unknown): Source => ({ data, error: null })
const captured = (
  url = `https://${domain}/legal/privacy-policy`,
  site = domain
) => source({ domain: site, url, source_page: `https://${site}/` })

describe('popup privacy-policy prefill', () => {
  it('uses the current store’s captured onboarding link', async () => {
    const { db, scopes } = database({ brand_privacy_links: captured() })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBe(
      'https://store.example/legal/privacy-policy'
    )
    expect(discovery).not.toHaveBeenCalled()
    expect(scopes.filter((s) => s.field === 'tenant_id')).toHaveLength(3)
    expect(
      scopes
        .filter((s) => s.field === 'tenant_id')
        .every((s) => s.value === 'tenant-1')
    ).toBe(true)
  })

  it('prefers the owner-approved footer URL, including a nonstandard route', async () => {
    const { db } = database({
      brand_privacy_links: captured(),
      delivery_policies: source({
        defaults: { privacyUrl: 'https://store.example/legal/data' }
      })
    })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBe(
      'https://store.example/legal/data'
    )
  })

  it('recovers an existing store’s saved policy evidence if no new capture exists', async () => {
    const { db } = database({
      brand_findings: source([
        { evidence: { url: 'https://other.example/privacy' } },
        { evidence: { url: 'https://store.example/pages/shipping' } },
        { evidence: { url: 'https://store.example/policies/privacy-policy' } }
      ])
    })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBe(
      'https://store.example/policies/privacy-policy'
    )
  })

  it('leaves an unknown policy empty and never fabricates a route', async () => {
    expect(await brandPrivacyUrl(database().db, 'tenant-1', domain)).toBeNull()
    expect(await brandPrivacyUrl(database().db, 'tenant-1', '')).toBeNull()
  })

  it.each([
    'https://other.example/privacy',
    'https://store.example.evil.test/privacy',
    'http://store.example/privacy',
    'https://owner@store.example/privacy',
    'javascript:alert(1)'
  ])('rejects untrusted saved URLs: %s', async (url) => {
    const { db } = database({
      brand_privacy_links: captured(url),
      delivery_policies: source({ defaults: { privacyUrl: url } }),
      brand_findings: source([{ evidence: { url } }])
    })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBeNull()
  })

  it('does not reuse captured links after a store changes websites', async () => {
    const { db } = database({
      brand_privacy_links: captured(
        'https://old.example/privacy',
        'old.example'
      )
    })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBeNull()
  })

  it('keeps an approved source available if optional capture storage is unavailable', async () => {
    const { db } = database({
      brand_privacy_links: { data: null, error: { code: '42P01' } },
      delivery_policies: source({
        defaults: { privacyUrl: 'https://store.example/privacy' }
      })
    })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBe(
      'https://store.example/privacy'
    )
  })

  it('discovers a missing policy for a store onboarded before capture existed', async () => {
    discovery.mockResolvedValue('https://store.example/policies/privacy-policy')
    expect(await brandPrivacyUrl(database().db, 'tenant-1', domain)).toBe(
      'https://store.example/policies/privacy-policy'
    )
    expect(discovery).toHaveBeenCalledOnce()
    expect(discovery).toHaveBeenCalledWith(domain)
  })

  it('still discovers when optional source reads fail', async () => {
    discovery.mockResolvedValue('https://store.example/legal/privacy')
    const { db } = database({
      brand_findings: { data: null, error: { code: '42P01' } }
    })
    expect(await brandPrivacyUrl(db, 'tenant-1', domain)).toBe(
      'https://store.example/legal/privacy'
    )
  })

  it('rechecks the discovered destination against the current store', async () => {
    discovery.mockResolvedValue('https://unrelated.example/privacy')
    expect(await brandPrivacyUrl(database().db, 'tenant-1', domain)).toBeNull()
  })
})
