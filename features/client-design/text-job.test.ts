import { beforeEach, expect, describe, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
vi.mock('@/features/onboarding/store-source', () => ({
  ownStoreSource: vi.fn()
}))
vi.mock('./brand-kit', async (original) => ({
  ...(await original<typeof import('./brand-kit')>()),
  readDesignFacts: async () => [{ fact: 'Free returns for 30 days' }],
  readBrandSocials: async () => []
}))
import { sampleStoreSource } from '@/features/email-build/ports'
import {
  flowTextInstructions,
  flowTextPromptKey
} from '@/features/journey/text-step'
import { ownStoreSource } from '@/features/onboarding/store-source'
import { clientDesignTools } from './engine'
import type { ClientDesignDb, DesignJob } from './store'

/** FLOW-115: one text of a flow, from claim to the saved words. */
const tenant = 'bea58105-bfa1-43f1-ab2c-959d9d9ceed0'
const owner = '00000000-0000-4000-8000-000000000001'
const jobId = '4828aef0-7c08-41e1-a1f2-34f4aca2f659'
const lease = 'a8a49bd2-73a1-4767-9fae-0166f6b1f8c1'
const claim = { job_id: jobId, lease_token: lease }
const words = 'You left something in your cart. It is still there for you.'
const text = {
  flow: '00000000-0000-4000-8000-000000000901',
  kind: 'cart',
  position: 2,
  of: 3,
  waitHours: 4,
  waitMinutes: 0,
  texts: true,
  pack: null
}

let job: Partial<DesignJob>
let campaign: { id: string; checkpoint: object; draft: object | null }
let submission: object | null
let others: { id: string; draft: object | null; checkpoint?: object }[]
let tables: string[]
let filters: [string, string, unknown][]
const rpc = vi.fn()

function tools() {
  const from = (table: string) => {
    tables.push(table)
    const one =
      table === 'client_design_jobs'
        ? job
        : table === 'reference_campaigns'
          ? campaign
          : table === 'client_design_submissions'
            ? submission
            : null
    const list = table === 'reference_campaigns' ? others : []
    const q = {
      select: () => q,
      eq: (column: string, value: unknown) => {
        filters.push([table, column, value])
        return q
      },
      neq: () => q,
      in: () => q,
      is: () => q,
      order: () => q,
      limit: () => q,
      maybeSingle: async () => ({ data: one, error: null }),
      then: (done: (answer: object) => unknown) =>
        Promise.resolve({ data: list, error: null }).then(done)
    }
    return q
  }
  return clientDesignTools(
    { from, rpc } as unknown as ClientDesignDb,
    { id: 'connector', tenant_id: tenant, actor_id: owner },
    'https://gros.example'
  )
}

beforeEach(async () => {
  tables = []
  filters = []
  submission = null
  others = [{ id: 'x', draft: { text: 'The other text' } }]
  job = {
    id: jobId,
    campaign_id: jobId,
    tenant_id: tenant,
    type: 'sequence_step',
    status: 'claimed',
    worker: owner,
    lease,
    lease_until: '2099-12-18T00:00:00.000Z',
    playbook: { version: 'text.1', text: flowTextInstructions, flow_step: 1 }
  }
  campaign = { id: jobId, checkpoint: { journeyFlow: text }, draft: null }
  const store = { ...(await sampleStoreSource.read('fixture')), sample: false }
  vi.mocked(ownStoreSource).mockReturnValue({ read: async () => store })
  rpc.mockReset()
  rpc.mockImplementation(async (name: string, args: Record<string, never>) => {
    if (name === 'client_design_claim') {
      job = {
        ...job,
        status: 'claimed',
        lease,
        lease_until: '2099-12-18T00:00:00.000Z',
        playbook: args.p_playbook
      }
      return { data: job, error: null }
    }
    // No edited prompt in the library.
    if (name !== 'client_design_submit_text') return { data: null, error: null }
    return {
      data: {
        design_id: '00000000-0000-4000-8000-0000000000d1',
        status: 'awaiting_approval'
      },
      error: null
    }
  })
})

const saved = () =>
  rpc.mock.calls.filter(([name]) => name === 'client_design_submit_text')

describe('a text job (FLOW-115)', () => {
  it('gets only the text playbook, and no reference or product work', async () => {
    job = { ...job, status: 'queued', playbook: null, lease: null }
    await tools().claim_job.call({ job_id: jobId, claim_request: lease })
    expect(job.playbook).toEqual({
      text: flowTextInstructions,
      version: expect.stringMatching(/^text\./),
      flow_step: 1
    })
    expect(flowTextPromptKey).toBe('client-claude-flow-text')
    expect(tables).not.toContain('competitor_emails')
    expect(
      await tools().get_design_playbook.call({
        job_id: jobId,
        job_type: 'sequence_step'
      })
    ).not.toHaveProperty('image_tool_policy')
  })

  it('reads one small brief with the voice, the facts and the other texts', async () => {
    const got = JSON.stringify(await tools().get_job.call({ job_id: jobId }))
    expect(got).toContain('"channel":"text"')
    expect(got).toContain('4 hours after')
    expect(got).toContain('The other text')
    expect(got).toContain('Free returns for 30 days')
    expect(got).toContain('brand_voice')
    expect(got).not.toMatch(/"reference"|campaign_direction|<html/)
  })

  it('does not read a text the owner took out of the flow (FLOW-118)', async () => {
    campaign.checkpoint = { journeyFlow: { ...text, removed: [3] } }
    others = [1, 3].map((position) => ({
      id: `x${position}`,
      draft: { text: `The words of ${position}` },
      checkpoint: { journeyFlow: { ...text, position } }
    }))
    const got = JSON.stringify(await tools().get_job.call({ job_id: jobId }))
    expect(got).toContain('The words of 1')
    expect(got).not.toContain('The words of 3')
  })

  it('takes an approved fact it was given itself', async () => {
    expect(
      await tools().submit_text.call({
        ...claim,
        version: 1,
        text: 'Good to have you here. Free returns for 30 days, so look around.'
      })
    ).toMatchObject({ saved: true })
  })

  it('reads every table for this store only', async () => {
    await tools().get_job.call({ job_id: jobId })
    await tools().submit_text.call({ ...claim, version: 1, text: words })
    // Submissions are found by the job, which was read for this store.
    for (const table of new Set(tables))
      expect(filters).toContainEqual(
        table === 'client_design_submissions'
          ? [table, 'job_id', jobId]
          : [table, 'tenant_id', tenant]
      )
  })

  it('saves words that pass, as the next version', async () => {
    expect(
      await tools().submit_text.call({
        ...claim,
        version: 1,
        text: ` ${words}\n`
      })
    ).toMatchObject({ saved: true, text: words, status: 'awaiting_approval' })
    expect(saved()).toEqual([
      [
        'client_design_submit_text',
        {
          t: tenant,
          actor: owner,
          job: jobId,
          p_lease: lease,
          p_version: 1,
          p_text: words
        }
      ]
    ])
  })

  it('gives the reasons back and saves nothing when a check fails', async () => {
    const answer = await tools().submit_text.call({
      ...claim,
      version: 1,
      text: 'Your cart is 20% off until Friday: https://a.example. Reply STOP'
    })
    expect(answer).toMatchObject({ saved: false, qa: { passed: false } })
    expect(JSON.stringify(answer)).toMatch(/link.*opt out.*date.*discount/i)
    expect(saved()).toEqual([])
  })

  it('needs the lease, and answers a repeated call from the saved words', async () => {
    await expect(
      tools().submit_text.call({
        ...claim,
        lease_token: '00000000-0000-4000-8000-0000000000ff',
        version: 1,
        text: words
      })
    ).rejects.toThrow()
    expect(saved()).toEqual([])
    // The answer was lost: the lease is given back, the words are there.
    job = {
      ...job,
      status: 'awaiting_approval',
      lease: null,
      lease_until: null
    }
    submission = { id: 'd1' }
    expect(
      await tools().submit_text.call({ ...claim, version: 1, text: words })
    ).toMatchObject({ saved: true })
  })

  it('shows the words the owner sees, after an undo too', async () => {
    campaign.draft = { text: words }
    submission = { version: 2, design: { text: 'Newer words' }, qa: {} }
    expect(await tools().get_saved_design.call(claim)).toMatchObject({
      owner_sees: { text: words },
      next_version: 3
    })
    submission = { version: 2, design: { text: words }, qa: {} }
    expect(await tools().get_saved_design.call(claim)).not.toHaveProperty(
      'owner_sees'
    )
  })

  it('is closed to every design tool, and an email job to submit_text', async () => {
    const all = tools()
    for (const name of [
      'preview_design',
      'submit_design',
      'review_copy',
      'get_campaign_context',
      'list_brand_photos'
    ] as const)
      await expect(all[name].call(claim), name).rejects.toThrow(
        'This job is a text message'
      )
    campaign.checkpoint = { journeyFlow: { ...text, position: 1 } }
    await expect(
      all.submit_text.call({ ...claim, version: 1, text: words })
    ).rejects.toThrow('This job is an email')
    expect(rpc).not.toHaveBeenCalled()
  })
})
