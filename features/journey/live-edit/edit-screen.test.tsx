// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: () => {}, push: () => {} })
}))
vi.mock('./actions', () => ({
  askLiveFlow: vi.fn(),
  leaveOut: vi.fn(),
  pushLive: vi.fn(),
  putOldBack: vi.fn(),
  sendPhone: vi.fn(),
  undoLiveAsk: vi.fn()
}))

import { klaviyoClient } from '@/lib/providers/klaviyo/client'
import { readFlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import { recordedFlowsTransport } from '@/lib/providers/klaviyo/recorded-flows'
import type { LiveChange } from './draft'
import { LiveCheckScreen, LiveEditScreen } from './edit-screen'
import type { LivePush } from './store'

afterEach(cleanup)
const client = klaviyoClient(`pk_${'0'.repeat(34)}`, {
  transport: recordedFlowsTransport(() => new Date())
})
const change = (over: Partial<LiveChange>): LiveChange => ({
  id: '00000000-0000-4000-8000-000000000001',
  ask: '00000000-0000-4000-8000-000000000009',
  words: 'a day later',
  step: 'C5',
  place: 'Flow',
  label: 'Wait before the Day 1 email: 2 days, was 1 day',
  out: false,
  what: { kind: 'wait', from: 1440, to: 2880 },
  ...over
})

it('has one Push button that says exactly what it pushes, and marks what moved on', async () => {
  const flow = await readFlowDefinition(client, 'FlwChk')
  render(
    await LiveCheckScreen({
      flow,
      sample: false,
      inbox: 'me@shop.example',
      client,
      asked: undefined,
      draft: {
        version: 4,
        changes: [
          change({}),
          change({
            id: '00000000-0000-4000-8000-000000000002',
            step: 'C6',
            place: 'Day 1 email',
            label: 'Subject: New',
            what: { kind: 'subject', from: 'Not this any more', to: 'New' }
          })
        ]
      },
      stop: null
    })
  )
  const push = screen.getByRole('button', { name: 'Push to live' })
  expect(Object.fromEntries(new FormData(push.closest('form')!))).toEqual({
    flow: 'FlwChk',
    seen: '4',
    changes: '00000000-0000-4000-8000-000000000001'
  })
  expect(screen.getByText(/so it stays out/)).toBeTruthy()
  expect(
    screen.getByRole('button', { name: 'Remove: Subject: New' })
  ).toBeTruthy()
})

it('says how a push went and offers the old version', async () => {
  const flow = await readFlowDefinition(client, 'FlwChk')
  const push: LivePush = {
    id: 'p1',
    kind: 'push',
    state: 'partly',
    items: [
      {
        step: 'C5',
        place: 'Flow',
        labels: ['Wait before the Day 1 email: 2 days, was 1 day'],
        changes: [],
        before: {},
        after: {},
        state: 'done'
      },
      {
        step: 'C6',
        place: 'Day 1 email',
        labels: ['Subject: New'],
        changes: [],
        before: {},
        after: {},
        state: 'asked'
      }
    ],
    note: 'The Day 1 email: Klaviyo has not confirmed this change.',
    restores: null,
    at: '2026-12-29T10:00:00Z'
  }
  render(
    <LiveEditScreen
      flow={flow}
      sample={false}
      inbox="me@shop.example"
      metrics={[]}
      client={client}
      choices={{}}
      asked="C2"
      draft={{ version: 1, changes: [] }}
      pushes={{ last: push, back: { push, items: push.items } }}
      when="Dec 29"
    />
  )
  expect(screen.getByText(/Only a part is in Klaviyo/)).toBeTruthy()
  expect(screen.getByText(push.note)).toBeTruthy()
  expect(
    screen.getByRole('button', { name: 'Put the old version back' })
  ).toBeTruthy()
  expect(screen.queryByText(/changes are live/)).toBeNull()
})
