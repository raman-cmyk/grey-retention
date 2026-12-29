import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
const mocks = vi.hoisted(() => ({ chosen: vi.fn(), read: vi.fn() }))
vi.mock('./pack-store', () => ({ chosenPack: mocks.chosen }))
vi.mock('@/features/design-packs/data', () => ({ designPack: mocks.read }))

import { flowClaudeUrl } from '@/features/client-design/skill'
import type { ClientDesignDb } from '@/features/client-design/store'
import { flowPackFor, keptFonts, madeFlowEmails } from './flow-pack'
import { flowStepSchema } from './recipes'
import { flowStepInstructions } from './step'

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const tenant = id(1)
const flow = id(2)
const step = (position: number, pack: string | null = null) =>
  flowStepSchema.parse({
    flow,
    kind: 'cart',
    position,
    of: 2,
    waitHours: position === 1 ? 1 : 24,
    pack
  })
const email = (n: number, emailType: string, role: string) => ({
  id: id(n),
  title: `Email ${n}`,
  emailType,
  role,
  quality: 5
})
const pack = (n: number, ...emails: ReturnType<typeof email>[]) => ({
  id: id(n),
  name: `Pack ${n}`,
  emails
})
const own = { id: id(10), reference_id: id(90) }
const warm = pack(
  20,
  email(21, 'abandoned_cart', 'first_touch'),
  email(22, 'abandoned_cart', 'follow_up')
)
const chose = (over: object) =>
  mocks.chosen.mockResolvedValue({
    pack: null,
    designs: null,
    failed: false,
    ...over
  })
const draft = { subject: 'Hi', preview: 'There', html: '<p>Hi</p>' }

/** The flow's emails, each with its draft and the playbook of its claim. */
function database(
  rows: { id: string; draft?: unknown; position: number; playbook?: object }[]
) {
  const filters: unknown[][] = []
  const from = (table: string) => {
    const query = {
      select: () => query,
      eq: (...args: unknown[]) => {
        filters.push([table, ...args])
        return query
      },
      in: () => query,
      then: (done: (value: unknown) => unknown) =>
        done({
          data: rows.map((row) =>
            table === 'client_design_jobs'
              ? { campaign_id: row.id, playbook: row.playbook ?? null }
              : {
                  id: row.id,
                  draft: row.draft ?? null,
                  checkpoint: { journeyFlow: step(row.position) }
                }
          ),
          error: null
        })
    }
    return query
  }
  return { db: { from } as unknown as ClientDesignDb, filters }
}
const waiting = [
  { id: own.id, position: 1 },
  { id: id(11), position: 2 }
]
beforeEach(() => {
  vi.clearAllMocks()
  chose({})
})

describe('the look a flow email is designed in (FLOW-DESIGN-001)', () => {
  it('uses the pack the owner has now while nothing is made', async () => {
    chose({ designs: warm })
    const { db, filters } = database(waiting)
    // The flow was built from the library, before the pack was chosen.
    expect(await flowPackFor(db, tenant, own, step(1))).toEqual({
      id: warm.id,
      email: id(21)
    })
    expect(await flowPackFor(db, tenant, own, step(2))).toEqual({
      id: warm.id,
      email: id(22)
    })
    expect(filters).toContainEqual(['reference_campaigns', 'tenant_id', tenant])
    // The email Build showed the owner stays.
    expect(
      await flowPackFor(db, tenant, { ...own, reference_id: id(22) }, step(1))
    ).toEqual({ id: warm.id, email: id(22) })
    chose({ pack: { key: 'bold' } })
    expect(await flowPackFor(db, tenant, own, step(1, 'clean'))).toEqual({
      style: 'bold'
    })
  })

  it('gives an email the owner added a look no planned one uses first (FLOW-121)', async () => {
    const more = {
      ...warm,
      emails: [...warm.emails, { ...warm.emails[1]!, id: id(23), quality: 0 }]
    }
    chose({ designs: more })
    const added = {
      ...step(3),
      waitHours: 72,
      added: { channel: 'email' as const, about: 'returns' }
    }
    expect(await flowPackFor(database(waiting).db, tenant, own, added)).toEqual(
      { id: warm.id, email: id(23) }
    )
  })

  it('forgets the look of an email that was taken out (FLOW-121)', async () => {
    chose({ pack: { key: 'bold' } })
    mocks.read.mockResolvedValue(warm)
    const { db } = database([
      { id: own.id, position: 1 },
      {
        id: id(11),
        position: 3,
        draft,
        playbook: { flow_pack: { id: warm.id, email: id(22) } }
      }
    ])
    expect(await flowPackFor(db, tenant, own, step(1))).toMatchObject({
      id: warm.id
    })
    expect(
      await flowPackFor(db, tenant, own, { ...step(1), removed: [3] })
    ).toEqual({ style: 'bold' })
  })

  it('keeps the look of the first email when another pack is chosen later', async () => {
    chose({ pack: { key: 'bold' } })
    mocks.read.mockResolvedValue(warm)
    const { db } = database([
      { id: own.id, position: 1 },
      {
        id: id(11),
        position: 2,
        draft,
        playbook: { flow_pack: { id: warm.id, email: id(22) } }
      }
    ])
    expect(await flowPackFor(db, tenant, own, step(1))).toEqual({
      id: warm.id,
      email: id(21)
    })
    expect(mocks.read).toHaveBeenCalledWith(db, warm.id)
    expect(mocks.chosen).not.toHaveBeenCalled()
  })

  it('keeps emails from before this rule as they were built', async () => {
    const { db } = database([{ id: own.id, position: 1, draft, playbook: {} }])
    expect(await flowPackFor(db, tenant, own, step(1, 'classic'))).toEqual({
      style: 'classic'
    })
    expect(await flowPackFor(db, tenant, own, step(1))).toBeNull()
  })

  it('uses a pack chosen after an email that was made without one', async () => {
    chose({ designs: warm })
    const { db, filters } = database([
      { id: id(11), position: 1, draft, playbook: { flow_pack: null } },
      { id: own.id, position: 2 }
    ])
    expect(await flowPackFor(db, tenant, own, step(2))).toEqual({
      id: warm.id,
      email: id(22)
    })
    expect(filters).toContainEqual(['client_design_jobs', 'tenant_id', tenant])
  })

  it('never guesses when the choice cannot be read', async () => {
    chose({ failed: true })
    await expect(
      flowPackFor(database(waiting).db, tenant, own, step(1))
    ).rejects.toThrow('design pack')
  })

  it('lists only emails that are made, not texts', async () => {
    const { db } = database([
      { id: own.id, position: 1, draft },
      { id: id(11), position: 2, draft: { text: 'Hi' } }
    ])
    expect(await madeFlowEmails(db, tenant, flow)).toEqual([
      {
        campaign: own.id,
        position: 1,
        minutes: 60,
        subject: 'Hi',
        preview: 'There',
        fonts: []
      }
    ])
  })

  it('keeps the creative fonts of the flow’s other emails (FLOW-FONTS-001)', () => {
    const made = (n: number, position: number, ...fonts: string[]) => ({
      campaign: id(n),
      position,
      minutes: 60,
      subject: 'Hi',
      preview: 'There',
      fonts
    })
    const all = [
      made(7, 3, 'Anton'),
      made(8, 1, 'Lora', 'Caveat'),
      made(9, 2, 'Oswald'),
      made(6, 4, 'Syne')
    ]
    // Not this email's own, one taken out of the flow, or the store's font.
    expect(keptFonts(all, id(9), { removed: [4] }, ['caveat'])).toEqual([
      'Lora',
      'Anton'
    ])
  })
})

it('opens Claude with the flow way of working, not the clone skill', () => {
  const prompt = new URL(flowClaudeUrl(own.id)).searchParams.get('q')!
  expect(prompt).toContain(own.id)
  expect(prompt).toContain('design pack')
  expect(prompt).toContain('submit_design')
  expect(prompt).not.toContain('steal')
  // Words before design, in the playbook itself.
  expect(flowStepInstructions.indexOf('WRITE THE WORDS')).toBeLessThan(
    flowStepInstructions.indexOf('DESIGN IT FOR THIS STORE')
  )
})
