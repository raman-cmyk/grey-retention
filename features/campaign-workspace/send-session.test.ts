import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  emptySend,
  restoreSession,
  SendSessionWriter,
  sessionInput
} from './send-session'
import type { SetupInput, SetupRow } from './setup-contract'
const call = vi.hoisted(() => vi.fn())
vi.mock('./setup-client', () => ({ setupCall: call }))
const request = '00000000-0000-4000-8000-000000000001'
const id = '00000000-0000-4000-8000-000000000002'
const reference = '00000000-0000-4000-8000-000000000003'
const session = {
  ...emptySend,
  request,
  design: reference,
  step: 3 as const,
  autoBuild: true,
  answers: {
    ...emptySend.answers,
    title: 'Winter product education',
    message:
      'Teach existing customers how to use our balm this winter. Exclude purchases in the last seven days.',
    productIds: ['balm'],
    offer: null,
    audience: 'PreviousBuyersWithoutRecentOrders',
    who: 'Previous balm purchasers, excluding buyers within seven days',
    audienceRules: {
      who: ['Previous balm purchasers'],
      not: ['Purchased within seven days']
    },
    date: '2027-01-12',
    time: '10:00'
  },
  products: [{ id: 'balm', title: 'Organic winter balm' }],
  log: [
    {
      from: 'you' as const,
      text: 'Educate previous buyers. No discounts. January 12 at 10 AM New York time. Exclude buyers from the last seven days.'
    }
  ]
}
const input = sessionInput(session, '2027-01-12')
const row = (
  input: SetupInput,
  revision = 1,
  state: 'draft' | 'submitted' = 'draft'
): SetupRow => ({
  id,
  revision,
  input,
  state,
  timezone: 'America/New_York',
  result:
    state === 'submitted'
      ? {
          jobs: [{ kind: 'reference', id: reference, index: 0 }],
          plannedSms: 0
        }
      : null,
  created_at: '2027-01-02T12:00:00Z',
  updated_at: '2027-01-02T12:00:00Z'
})
beforeEach(() => {
  call.mockReset()
})
describe('continuous email session', () => {
  it('round trips every confirmed choice, exclusion, original description and selected reference', () => {
    const restored = restoreSession(JSON.parse(JSON.stringify(row(input))))!
    expect(restored.answers).toEqual(session.answers)
    expect(restored.log).toEqual(session.log)
    expect(restored.design).toBe(reference)
    expect(restored.row?.timezone).toBe('America/New_York')
    expect(restored.autoBuild).toBe(true)
    expect(restored.building).toBe(false)
    expect(restored.request).toBe(request)
    expect(input).toMatchObject({
      offerCode: null,
      audience: session.answers.audience,
      date: '2027-01-12',
      time: '10:00',
      reference
    })
  })
  it('serializes overlapping step saves against one row and increasing revisions', async () => {
    let revision = 0
    call.mockImplementation(async (x) =>
      x.op === 'recover' ? { setup: null } : { setup: row(x.input, ++revision) }
    )
    const writer = new SendSessionWriter(request)
    const next = { ...input, brief: 'More specific instructions.' }
    await Promise.all([writer.save(input), writer.save(next)])
    const writes = call.mock.calls
      .map(([x]) => x)
      .filter((x) => x.op === 'save')
    expect(writes.map((x) => [x.request, x.id, x.revision])).toEqual([
      [request, null, 0],
      [request, id, 1]
    ])
    await writer.save(next)
    expect(call.mock.calls.filter(([x]) => x.op === 'save')).toHaveLength(2)
  })
  it('recovers a committed save whose response was lost before saving newer choices', async () => {
    let stored: SetupRow | null = null
    let lost = true
    call.mockImplementation(async (x) => {
      if (x.op === 'recover') return { setup: stored }
      stored = row(x.input, (stored?.revision ?? 0) + 1)
      if (lost) {
        lost = false
        throw new TypeError('offline')
      }
      return { setup: stored }
    })
    const writer = new SendSessionWriter(request)
    await expect(writer.save(input)).rejects.toThrow('offline')
    await writer.save({ ...input, time: '11:00' })
    expect(
      call.mock.calls.filter(([x]) => x.op === 'save').map(([x]) => x.id)
    ).toEqual([null, id])
    expect(stored).toMatchObject({ id, revision: 2, input: { time: '11:00' } })
  })
  it('resumes an accepted generation without writing or creating another setup', async () => {
    const submitted = row(input, 1, 'submitted')
    call.mockResolvedValue({ setup: submitted })
    expect(await new SendSessionWriter(request).save(input)).toEqual(submitted)
    expect(call).toHaveBeenCalledTimes(1)
    expect(call).toHaveBeenCalledWith({ op: 'recover', request })
    expect(restoreSession(submitted)).toMatchObject({
      built: true,
      request,
      design: reference
    })
  })
  it('does not overwrite a different revision after an uncertain save', async () => {
    const initial = row(input)
    call
      .mockResolvedValueOnce({ setup: initial })
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({
        setup: row({ ...input, brief: 'Edited in another tab' }, 3)
      })
    const writer = new SendSessionWriter(request, initial)
    await expect(writer.save({ ...input, time: '11:00' })).rejects.toThrow(
      'offline'
    )
    await expect(writer.save({ ...input, time: '12:00' })).rejects.toThrow(
      'another window'
    )
    expect(call.mock.calls.filter(([x]) => x.op === 'save')).toHaveLength(1)
  })
  it('keeps the complete brief and selections even with a long conversation', () => {
    const long = sessionInput(
      {
        ...session,
        log: Array.from({ length: 100 }, () => ({
          from: 'gros' as const,
          text: 'x'.repeat(1000)
        }))
      },
      '2027-01-12'
    )
    expect(
      new TextEncoder().encode(JSON.stringify(long)).length
    ).toBeLessThanOrEqual(18000)
    expect(long.brief).toBe(input.brief)
    expect(long.conversation?.answers).toEqual(input.conversation?.answers)
  })
})
