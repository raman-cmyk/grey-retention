import { expect, it, vi } from 'vitest'
import type { Planned, PlanOptions } from './month-board'
import { makePlanned, planRequest } from './month-create'

const options = {
  products: [{ id: 'p1', title: 'Sheets' }],
  audiences: [{ id: 'Engaged90', label: 'Engaged 90 days' }],
  offers: []
} as unknown as PlanOptions
const email: Planned = {
  date: '2027-02-09',
  title: 'New sheets',
  channel: 'email_design',
  goal: 'Show the sheets.',
  reference: null,
  kind: 'sales',
  products: ['Sheets']
}
const chat = '10000000-0000-4000-8000-000000000001'
const refused = (status: number) => Object.assign(new Error('no'), { status })
type Input = { op: string; request?: string; id: string | null }
/** What the server does with a request it knows, or that has other choices. */
function server(first: (input: Input) => unknown = () => null) {
  const ops: Input[] = []
  const call = vi.fn(async (input: unknown) => {
    const x = input as Input
    ops.push(x)
    const said = first(x)
    if (said instanceof Error) throw said
    return said ?? { setup: { id: 's1', revision: 1, state: 'draft' } }
  })
  return { ops, call: call as never }
}
const now = async () => {}

it('asks with the same valid id for the same email, and another for others', async () => {
  const id = await planRequest(chat, email)
  expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-/)
  expect(await planRequest(chat, { ...email, goal: 'Other' })).toBe(id)
  expect(await planRequest(chat, { ...email, date: '2027-02-10' })).not.toBe(id)
})
it('does not build an email that is already submitted', async () => {
  const { ops, call } = server(() => ({
    setup: { id: 's1', revision: 1, state: 'submitted' }
  }))
  await makePlanned(chat, email, options, call, now)
  expect(ops.map((x) => x.op)).toEqual(['save'])
})
it('waits when many were started, with the same request', async () => {
  let busy = 2
  const { ops, call } = server((x) =>
    x.op === 'save' && busy-- > 0 ? refused(429) : null
  )
  const wait = vi.fn(now)
  await makePlanned(chat, email, options, call, wait)
  expect(wait).toHaveBeenCalledTimes(2)
  expect(ops.map((x) => x.op)).toEqual(['save', 'save', 'save', 'build'])
  expect(new Set(ops.slice(0, 3).map((x) => x.request)).size).toBe(1)
})
it('never makes a second one when it was started with another design', async () => {
  const saved = (state: string) =>
    server((x) =>
      x.op === 'list'
        ? { setups: [{ id: 's0', revision: 2, state, input: email }] }
        : x.op === 'save' && x.id === null
          ? refused(409)
          : null
    )
  const made = saved('submitted')
  await makePlanned(chat, email, options, made.call, now)
  expect(made.ops.map((x) => x.op)).toEqual(['save', 'list'])
  const draft = saved('draft')
  await makePlanned(chat, email, options, draft.call, now)
  expect(draft.ops.map((x) => x.op)).toEqual(['save', 'list', 'save', 'build'])
  expect(draft.ops[2]!.id).toBe('s0')
})
it('gives up on any other problem', async () => {
  const { call } = server(() => refused(400))
  await expect(makePlanned(chat, email, options, call, now)).rejects.toThrow()
})
