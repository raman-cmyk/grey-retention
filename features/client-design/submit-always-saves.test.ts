// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: () => ({
    read: async () => {
      throw new Error('The catalog is offline.')
    }
  })
}))
const footer = vi.hoisted(() => ({ read: vi.fn(), image: vi.fn() }))
vi.mock('@/features/brand-footer/data', () => ({
  readFooterBrand: footer.read
}))
vi.mock('@/features/email-replica/capture', async (original) => ({
  ...(await original<typeof import('@/features/email-replica/capture')>()),
  fetchCaptureImage: footer.image
}))
import { withGrosFooter } from './brand-footer'
import { clientDesignTools } from './engine'
import type { ClientDesignDb } from './store'

const jobId = '4828aef0-7c08-41e1-a1f2-34f4aca2f659'
const lease = 'a8a49bd2-73a1-4767-9fae-0166f6b1f8c1'
const actor = { id: 'connection', actor_id: 'owner', tenant_id: 'tenant' }
const design = {
  job_id: jobId,
  lease_token: lease,
  version: 1,
  html: '<p>Hello</p>',
  sections: [
    {
      id: 'hero',
      kind: 'live_text' as const,
      html: '<p>Hello</p>',
      link: null,
      alt: null
    }
  ],
  asset_ids: [],
  subject: 'A calm balm',
  preview_text: 'For perfume people'
}
const rpc = vi.fn()

function connector(status: string, try_count = 0) {
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: () => query,
      maybeSingle: async () => ({
        data:
          table === 'client_design_jobs'
            ? {
                id: jobId,
                campaign_id: jobId,
                worker: actor.actor_id,
                lease,
                lease_until: '2099-12-28T00:00:00Z',
                status,
                try_count,
                problem: null,
                playbook: { version: 'v1', text: '' }
              }
            : null,
        error: null
      })
    }
    return query
  }
  return clientDesignTools(
    { from, rpc } as unknown as ClientDesignDb,
    actor,
    'https://gros.example'
  )
}
beforeEach(() => {
  footer.read.mockReset().mockRejectedValue(new Error('offline'))
  footer.image.mockReset().mockResolvedValue({ ok: true })
  rpc.mockReset().mockResolvedValue({ data: { status: 'saved' }, error: null })
})

describe('a submitted design is always saved as a draft', () => {
  it.each([
    ['the first try', 'claimed', 0],
    ['the last try', 'qa_failed', 2],
    ['a held job', 'needs_you', 0]
  ])(
    'keeps the email on %s when GROS cannot check it',
    async (_name, status, tries) => {
      await connector(status, tries).submit_design.call(design)
      expect(rpc).toHaveBeenCalledExactlyOnceWith(
        'client_design_submit',
        expect.objectContaining({
          p_draft: {
            subject: design.subject,
            preview: design.preview_text,
            html: withGrosFooter(design.html),
            links: [],
            editorial_brief: null
          },
          p_qa: expect.objectContaining({ passed: false }),
          p_phone: null
        })
      )
      const [, args] = rpc.mock.calls[0]!
      expect(args.p_qa.issues[0].message).toContain('could not finish checking')
    }
  )

  it('ends the email with the footer the owner chose, without a logo that does not load', async () => {
    const brand = {
      name: 'Cedar Lane',
      site: 'https://cedarlane.example',
      logo: 'https://cedarlane.example/logo.png',
      font: 'Arial',
      ink: '#111111',
      background: '#ffffff',
      accent: '#111111',
      dark: '#111111'
    }
    footer.read.mockResolvedValue({ brand, style: 'logo', socials: [] })
    await connector('claimed').submit_design.call(design)
    const [, args] = rpc.mock.calls[0]!
    expect(args.p_draft.html).toContain(brand.logo)
    // Claude's own design is kept without the footer.
    expect(args.p_design.html).toBe(design.html)

    footer.image.mockResolvedValue({ ok: false, failure: 'broken' })
    rpc.mockClear()
    await connector('claimed').submit_design.call(design)
    const without = rpc.mock.calls[0]![1].p_draft.html
    expect(without).not.toContain(brand.logo)
    expect(without).toContain('Cedar Lane</p>')
  })

  it('records the note and keeps the email when Claude holds it', async () => {
    await connector('claimed').submit_design.call({
      ...design,
      review_note: 'The price may be wrong.'
    })
    expect(rpc.mock.calls.map(([name]) => name)).toEqual([
      'client_design_problem',
      'client_design_submit'
    ])
    expect(rpc.mock.calls[1]![1].p_draft.html).toBe(withGrosFooter(design.html))
  })

  it('keeps a previewed email when the checks stop, and still reports it', async () => {
    await expect(
      connector('claimed').preview_design.call(design)
    ).rejects.toThrow()
    expect(rpc).toHaveBeenCalledExactlyOnceWith(
      'client_design_keep_draft',
      expect.objectContaining({
        p_draft: expect.objectContaining({
          html: withGrosFooter(design.html)
        }),
        p_warnings: expect.stringContaining('could not finish checking')
      })
    )
  })
})
