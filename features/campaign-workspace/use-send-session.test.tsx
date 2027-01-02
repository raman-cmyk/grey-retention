import { useState } from 'react'
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor
} from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { emptySend } from './send-session'
import { useSendSession } from './use-send-session'
import type { SetupInput, SetupRow } from './setup-contract'
const call = vi.hoisted(() => vi.fn())
vi.mock('./setup-client', () => ({ setupCall: call }))
const request = '00000000-0000-4000-8000-000000000001',
  id = '00000000-0000-4000-8000-000000000002'
let stored: SetupRow | null = null
function Harness({ scope = 'example:owner' }: { scope?: string }) {
  const [send, setSend] = useState(emptySend)
  const session = useSendSession({ send, setSend, date: '2027-01-12', scope })
  return (
    <>
      <span>{session.ready ? 'Ready' : 'Reading'}</span>
      <p>{send.answers.message || 'Empty email'}</p>
      <p>{send.row?.timezone}</p>
      <p>{send.built ? `Continuing ${send.row?.id}` : 'Not submitted'}</p>
      <button
        onClick={() =>
          setSend({
            ...emptySend,
            request,
            answers: {
              ...emptySend.answers,
              message:
                'Teach previous customers winter care. Exclude buyers within seven days.',
              audience: 'PreviousBuyersWithoutRecentOrders',
              offer: null,
              date: '2027-01-12'
            }
          })
        }
      >
        Describe
      </button>
    </>
  )
}
beforeEach(() => {
  localStorage.clear()
  call.mockReset()
  stored = null
  call.mockImplementation(async (x: { op: string; input: SetupInput }) => {
    if (x.op === 'recover') return { setup: stored }
    stored = {
      id,
      revision: (stored?.revision ?? 0) + 1,
      input: x.input,
      state: 'draft',
      result: null,
      timezone: 'America/New_York',
      created_at: '2027-01-02T12:00:00Z',
      updated_at: '2027-01-02T12:00:00Z'
    }
    return { setup: stored }
  })
})
afterEach(cleanup)
describe('email session recovery after closing the browser', () => {
  it('autosaves a completed step once and restores the same accepted job after remount', async () => {
    const first = render(<Harness />)
    await screen.findByText('Ready')
    fireEvent.click(screen.getByRole('button', { name: 'Describe' }))
    await waitFor(() =>
      expect(stored?.input.audience).toBe('PreviousBuyersWithoutRecentOrders')
    )
    expect(stored?.input.conversation?.answers.offer).toBeNull()
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 900))
    })
    expect(call.mock.calls.filter(([x]) => x.op === 'save')).toHaveLength(1)
    first.unmount()
    // Submission finished on the server while the owner was away.
    stored = {
      ...stored!,
      state: 'submitted',
      result: { jobs: [{ kind: 'reference', id, index: 0 }], plannedSms: 0 }
    }
    render(<Harness />)
    expect(await screen.findByText(`Continuing ${id}`)).toBeVisible()
    expect(
      screen.getByText(
        'Teach previous customers winter care. Exclude buyers within seven days.'
      )
    ).toBeVisible()
    expect(screen.getByText('America/New_York')).toBeVisible()
    expect(call.mock.calls.filter(([x]) => x.op === 'save')).toHaveLength(1)
  })
  it('does not recover another workspace owner’s conversation from browser storage', async () => {
    const first = render(<Harness />)
    await screen.findByText('Ready')
    fireEvent.click(screen.getByRole('button', { name: 'Describe' }))
    await waitFor(() => expect(stored).not.toBeNull())
    first.unmount()
    render(<Harness scope="another:owner" />)
    expect(await screen.findByText('Empty email')).toBeVisible()
  })
})
