import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const supabase = vi.hoisted(() => ({ createClient: vi.fn() }))
const auth = vi.hoisted(() => ({ requireRequestContext: vi.fn() }))
const live = vi.hoisted(() => ({ liveSwitches: vi.fn() }))
const watch = vi.hoisted(() => ({
  modelsInUseNow: vi.fn(() => ({ inUse: [], unpriced: [] })),
  retirementWatch: vi.fn()
}))
vi.mock('@/lib/supabase/server', () => supabase)
vi.mock('@/features/auth/application/request-context', () => auth)
vi.mock('./actions', () => ({
  operationAction: vi.fn(async () => ({})),
  acceptInvite: vi.fn(async () => ({}))
}))
vi.mock('./live-switches', () => live)
vi.mock('@/features/ai/retirement-watch', () => watch)
vi.mock('server-only', () => ({}))
const reads = vi.hoisted(() => ({ readStores: vi.fn(), readTeam: vi.fn() }))
vi.mock('@/features/admin-console/data', () => reads)

import { LiveSwitchesPanel, JobsPanel, RetirementWatchPanel } from './panels'
import { SupportPanel } from './support-panel'

const cedar = '00000000-0000-4000-8000-000000000101'
const ticket = '00000000-0000-4000-8000-0000000000b1'
const gros = '00000000-0000-4000-8000-000000000002'
const owner = '00000000-0000-4000-8000-000000000003'
const job = (n: number, kind: string, status: string, code?: string) => ({
  id: `00000000-0000-4000-8000-0000000000c${n}`,
  tenant_id: cedar,
  kind,
  status,
  attempt: n,
  error_code: code ?? null,
  updated_at: '2027-01-02T09:00:00Z'
})
const diagnostics = {
  tenants: [{ id: cedar, name: 'Cedar Lane' }],
  jobs: [
    job(1, 'email.build', 'running'),
    job(2, 'results.pull', 'succeeded'),
    job(4, 'brand.read_site', 'failed', 'timeout')
  ]
}

/** A Supabase stand-in: each table answers once its chain is awaited. */
function database(
  tables: Record<string, { data: unknown; error: unknown }>,
  rpc: { data: unknown; error: unknown } = { data: diagnostics, error: null }
) {
  const chain = (result: { data: unknown; error: unknown }) => {
    const link: Record<string, unknown> = {}
    for (const step of ['select', 'eq', 'in', 'order', 'limit'])
      link[step] = () => link
    link.then = (done: (value: unknown) => unknown) => done(result)
    return link
  }
  const db = {
    rpc: vi.fn(async () => rpc),
    from: vi.fn((table: string) =>
      chain(tables[table] ?? { data: [], error: null })
    )
  }
  supabase.createClient.mockResolvedValue(db)
  return db
}

const tickets = {
  data: [
    {
      id: ticket,
      tenant_id: cedar,
      creator_id: owner,
      subject: 'Klaviyo drafts',
      kind: 'support',
      state: 'open',
      revision: 2
    }
  ],
  error: null
}
const messages = {
  data: [
    {
      id: 'm1',
      ticket_id: ticket,
      actor_id: owner,
      body: 'Where do my drafts go?',
      created_at: '2027-01-02T09:00:00Z'
    },
    {
      id: 'm2',
      ticket_id: ticket,
      actor_id: gros,
      body: 'In Klaviyo, under Campaigns.',
      created_at: '2027-01-02T10:00:00Z'
    }
  ],
  error: null
}

beforeEach(() => {
  reads.readStores.mockResolvedValue([{ id: cedar, name: 'Cedar Lane' }])
  reads.readTeam.mockResolvedValue({ admins: [{ profileId: gros }] })
  auth.requireRequestContext.mockResolvedValue({
    kind: 'admin',
    userId: 'u',
    adminRole: 'super_admin'
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('Operations cards (UI-ADM)', () => {
  it('lists the go-live switches, and marks only the one that needs the admin', async () => {
    live.liveSwitches.mockReturnValue([
      { label: 'Real AI', state: 'on', detail: 'On: Gemini.' },
      {
        label: 'Klaviyo drafts',
        state: 'attention',
        detail: 'Set, but it cannot work.'
      },
      { label: 'Inbox', state: 'off', detail: 'Off: sample inbox.' }
    ])
    render(await LiveSwitchesPanel())
    expect(auth.requireRequestContext).toHaveBeenCalledWith('admin')
    expect(
      screen.getByText('1 needs a fix, 1 off, 1 on. They are set in Vercel.')
    ).toBeInTheDocument()
    const rows = within(
      screen.getByRole('table', { name: 'Go-live switches' })
    ).getAllByRole('row')
    // What needs a fix first, then off, then on.
    expect(rows.slice(1).map((r) => r.textContent)).toEqual([
      'Klaviyo draftsNeeds youSet, but it cannot work.',
      'InboxOffSample inbox.',
      'Real AIOnGemini.'
    ])
  })

  it('says when no AI model is in use, and marks a model that shuts down', async () => {
    watch.retirementWatch.mockReturnValue([])
    render(await RetirementWatchPanel())
    expect(screen.getByText(/No AI model is in use/)).toBeInTheDocument()
    cleanup()
    watch.retirementWatch.mockReturnValue([
      { name: 'gemini-x', state: 'soon', detail: 'Shuts down on 1 Dec.' }
    ])
    render(await RetirementWatchPanel())
    expect(
      within(screen.getByRole('list', { name: 'Models in use' })).getByText(
        'Needs you'
      )
    ).toBeInTheDocument()
  })

  it('lists failed jobs, then working ones, and only counts the finished', async () => {
    database({})
    render(await JobsPanel())
    expect(screen.getByText('1 of the latest 3 finished')).toBeInTheDocument()
    const rows = within(
      screen.getByRole('table', { name: 'Failed and working jobs' })
    ).getAllByRole('row')
    expect(rows).toHaveLength(3)
    expect(rows[1]).toHaveTextContent(
      'Brand read siteCedar LaneFailed4 tries · code timeout'
    )
    expect(rows[2]).toHaveTextContent('Email buildCedar LaneRunning1 try')
    expect(
      within(rows[1]!).getByRole('link', { name: 'Cedar Lane' })
    ).toHaveAttribute('href', `/admin/clients/${cedar}?section=activity`)
  })

  it('says when the jobs cannot be read, with a way to try again', async () => {
    database({}, { data: null, error: { code: '42501' } })
    render(await JobsPanel())
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The jobs could not be read.'
    )
    expect(screen.getByRole('link', { name: 'Try again' })).toHaveAttribute(
      'href',
      '/admin/operations'
    )
  })
})

describe('the support queue (UI-ADM)', () => {
  it('shows each thread as a tile with its messages and a reply that sets its state', async () => {
    database({ support_tickets: tickets, support_messages: messages })
    render(await SupportPanel({}))
    expect(auth.requireRequestContext).toHaveBeenCalledWith('admin')
    const thread = within(screen.getByRole('list', { name: 'Support threads' }))
      .getAllByRole('listitem')
      .find((li) => within(li).queryByRole('heading'))!
    expect(
      within(thread).getByRole('heading', { name: 'Klaviyo drafts' })
    ).toBeInTheDocument()
    expect(thread).toHaveTextContent('Support · Open · Cedar Lane')
    expect(within(thread).getByText('Needs you')).toBeInTheDocument()
    expect(
      within(
        within(thread).getByRole('list', { name: 'Messages: Klaviyo drafts' })
      )
        .getAllByRole('listitem')
        .map((m) => m.textContent)
    ).toEqual([
      'Where do my drafts go?Store · 2 Jan 2027, 09:00 UTC',
      'In Klaviyo, under Campaigns.GROS · 2 Jan 2027, 10:00 UTC'
    ])
    expect(within(thread).getByLabelText('Your reply')).toBeRequired()
    // A reply answers it, so it stops waiting unless the admin says so.
    expect(within(thread).getByLabelText('After this reply')).toHaveValue(
      'in_progress'
    )
    const save = within(thread).getByRole('button', {
      name: 'Send reply: Klaviyo drafts'
    })
    const form = save.closest('form')!
    for (const [name, value] of [
      ['surface', 'admin'],
      ['kind', 'reply_ticket'],
      ['tenant', cedar],
      ['id', ticket],
      ['revision', '2']
    ])
      expect(form.querySelector(`input[name="${name}"]`)).toHaveValue(value)
  })

  it('never makes a request Planned by itself: the store reads that as a promise', async () => {
    database({
      support_tickets: {
        data: [{ ...tickets.data[0], kind: 'feedback' }],
        error: null
      },
      support_messages: messages
    })
    render(await SupportPanel({}))
    const after = screen.getByLabelText('After this reply')
    expect(after).toHaveValue('open')
    expect(
      within(after)
        .getAllByRole('option')
        .map((o) => o.textContent)
    ).toEqual(['Open', 'Planned', 'Done'])
  })

  it('says when there are no threads, or when they cannot be read', async () => {
    database({ support_tickets: { data: [], error: null } })
    render(await SupportPanel({}))
    expect(
      screen.getByText('No store is waiting for an answer.')
    ).toBeInTheDocument()
    cleanup()
    database({ support_tickets: { data: null, error: { code: '42501' } } })
    render(await SupportPanel({}))
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The questions could not be read.'
    )
  })
})
