// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { sampleAsk } from '@/features/competitors/intelligence/passes'
import { sampleSiteFetcher, type SiteFetcher } from './fetch'
import { readBrandSite } from './worker'

type Db = Parameters<typeof readBrandSite>[0]
type Job = Parameters<typeof readBrandSite>[1]
const domain = 'cedar-lane.example'
const job = {
  id: 'job-1',
  tenant_id: 'tenant-1',
  lease_token: 'lease-1',
  kind: 'brand.read_site',
  input: { domain }
} as unknown as Job

function setup(
  footer: string,
  result: { data: boolean; error: { code: string } | null } = {
    data: true,
    error: null
  }
) {
  const calls: { name: string; args: Record<string, unknown> }[] = []
  const chain = {
    select: () => chain,
    eq: () => chain,
    single: async () => ({ data: { brand_name: 'Cedar Lane' }, error: null })
  }
  const db = {
    from: () => chain,
    rpc: async (name: string, args: Record<string, unknown>) => {
      calls.push({ name, args })
      return name === 'record_site_privacy'
        ? result
        : { data: true, error: null }
    }
  } as unknown as Db
  const sample = sampleSiteFetcher(domain)
  const fetch = vi.fn(async (url: string) => {
    const read = await sample.fetch(url)
    return read.ok && url === `https://${domain}/`
      ? { ...read, html: `${read.html}<footer>${footer}</footer>` }
      : read
  })
  const fetcher: SiteFetcher = { live: false, fetch }
  return { db, calls, fetch, fetcher }
}

describe('onboarding privacy-policy persistence', () => {
  it('saves the discovered link with provenance under the existing job lease without fetching another page', async () => {
    const read = setup('<a href="/policies/privacy-policy">Privacy policy</a>')
    const run = await readBrandSite(read.db, job, {
      fetcher: () => read.fetcher,
      askFor: () => sampleAsk
    })
    expect(read.calls.find((c) => c.name === 'record_site_privacy')).toEqual({
      name: 'record_site_privacy',
      args: {
        job: 'job-1',
        lease: 'lease-1',
        policy_url: 'https://cedar-lane.example/policies/privacy-policy',
        source_page: 'https://cedar-lane.example/',
        link_label: 'Privacy policy'
      }
    })
    expect(read.calls.at(-1)?.name).toBe('record_site_findings')
    expect(read.fetch).toHaveBeenCalledTimes(7)
    expect(read.fetch.mock.calls.some(([url]) => url.includes('privacy'))).toBe(
      false
    )
    expect(run.privacy).toBe(true)
  })

  it.each([
    '<a href="/about">About</a>',
    '<a href="https://other.example/privacy">Privacy policy</a>'
  ])('does not persist an invented or untrusted link', async (footer) => {
    const read = setup(footer)
    await readBrandSite(read.db, job, {
      fetcher: () => read.fetcher,
      askFor: () => sampleAsk
    })
    expect(read.calls.some((c) => c.name === 'record_site_privacy')).toBe(false)
  })

  it.each([
    { data: false, error: null },
    { data: false, error: { code: '23514' } }
  ])(
    'keeps the existing findings path when a link cannot be kept: %j',
    async (result) => {
      const read = setup('<a href="/privacy">Privacy policy</a>', result)
      const run = await readBrandSite(read.db, job, {
        fetcher: () => read.fetcher,
        askFor: () => sampleAsk
      })
      expect(run.privacy).toBeUndefined()
      expect(read.calls.at(-1)?.name).toBe('record_site_findings')
    }
  )
})
