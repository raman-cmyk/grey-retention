import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'

vi.mock('./actions', () => ({
  markEmailExample: vi.fn(async () => ({ message: 'Saved.' })),
  removeEmailExample: vi.fn(async () => ({ message: 'Removed.' }))
}))

import { markEmailExample, removeEmailExample } from './actions'
import { ExamplesCard } from './examples-card'
import type { ExamplesView } from './examples'

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const view: ExamplesView = {
  examples: [
    {
      id: '11111111-1111-4111-8111-111111111111',
      ref: 'MSG1',
      subject: 'New linen just landed',
      sentAt: '2026-11-02T15:00:00Z',
      verdict: 'like',
      reason: '',
      use: 'used'
    },
    {
      id: '22222222-2222-4222-8222-222222222222',
      ref: 'MSG2',
      subject: 'LAST CHANCE!!!',
      sentAt: '2026-11-20T15:00:00Z',
      verdict: 'never',
      reason: 'Too pushy, all caps',
      use: 'used'
    },
    {
      id: '33333333-3333-4333-8333-333333333333',
      ref: 'MSG0',
      subject: 'Spring sale',
      sentAt: '2025-03-01T15:00:00Z',
      verdict: 'like',
      reason: '',
      use: 'gone'
    }
  ],
  choices: [
    { id: 'MSG3', subject: 'Winter edit', sentAt: '2026-12-01T15:00:00Z' }
  ]
}

describe('ExamplesCard', () => {
  it('lists each example with what the owner thinks and why', () => {
    render(<ExamplesCard view={view} editor assistant="GROS" timezone="UTC" />)
    const list = screen.getByRole('list', { name: 'Example emails' })
    const never = within(list).getByText('LAST CHANCE!!!').closest('li')!
    expect(within(never).getByText(/Never again/)).toBeInTheDocument()
    expect(within(never).getByText(/Too pushy, all caps/)).toBeInTheDocument()
    const like = within(list).getByText('New linen just landed').closest('li')!
    expect(within(like).getByText(/You like it/)).toBeInTheDocument()
  })

  it('lets the owner save a new example from the emails his store sent', async () => {
    const user = userEvent.setup()
    render(<ExamplesCard view={view} editor assistant="GROS" timezone="UTC" />)
    expect(
      screen.getByRole('option', { name: /Winter edit/ })
    ).toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('What you think'), 'never')
    await user.type(
      screen.getByLabelText('Why (needed for Never again)'),
      'Too long'
    )
    await user.click(screen.getByRole('button', { name: 'Save example' }))
    const form = vi.mocked(markEmailExample).mock.calls[0]![1] as FormData
    expect(form.get('message')).toBe('MSG3')
    expect(form.get('verdict')).toBe('never')
    expect(form.get('reason')).toBe('Too long')
  })

  it('removes one example by its id', async () => {
    const user = userEvent.setup()
    render(<ExamplesCard view={view} editor assistant="GROS" timezone="UTC" />)
    await user.click(
      screen.getByRole('button', { name: 'Remove: LAST CHANCE!!!' })
    )
    const form = vi.mocked(removeEmailExample).mock.calls[0]![1] as FormData
    expect(form.get('id')).toBe('22222222-2222-4222-8222-222222222222')
  })

  it('gives staff the list without the form or Remove', () => {
    render(
      <ExamplesCard
        view={view}
        editor={false}
        assistant="GROS"
        timezone="UTC"
      />
    )
    expect(screen.getByText('LAST CHANCE!!!')).toBeInTheDocument()
    expect(screen.queryAllByRole('button')).toHaveLength(0)
    expect(screen.queryByLabelText('Email')).not.toBeInTheDocument()
  })

  it('says which examples the writers no longer read, and why', () => {
    render(<ExamplesCard view={view} editor assistant="Ava" timezone="UTC" />)
    const list = screen.getByRole('list', { name: 'Example emails' })
    const gone = within(list).getByText('Spring sale').closest('li')!
    expect(
      within(gone).getByText(/Not used: no longer in your Klaviyo history/)
    ).toBeInTheDocument()
    const used = within(list).getByText('LAST CHANCE!!!').closest('li')!
    expect(within(used).queryByText(/Not used/)).not.toBeInTheDocument()
    expect(
      screen.getByText(/Ava .* uses your 8 newest of each kind/)
    ).toBeInTheDocument()
  })

  it('tells the owner sent emails appear after the Klaviyo read', () => {
    render(
      <ExamplesCard
        view={{ examples: [], choices: [] }}
        editor
        assistant="Ava"
        timezone="UTC"
      />
    )
    expect(screen.getByText('No examples yet.')).toBeInTheDocument()
    expect(
      screen.getByRole('link', { name: 'Open Klaviyo settings' })
    ).toHaveAttribute('href', '/settings#klaviyo')
    expect(
      screen.getByText(/appear here after Ava reads your Klaviyo history/)
    ).toBeInTheDocument()
  })

  it('says plainly when the examples could not be read', () => {
    render(<ExamplesCard view={null} editor assistant="GROS" timezone="UTC" />)
    expect(
      screen.getByText(/could not read your example emails/)
    ).toBeInTheDocument()
    expect(screen.queryByRole('button')).not.toBeInTheDocument()
  })
})
