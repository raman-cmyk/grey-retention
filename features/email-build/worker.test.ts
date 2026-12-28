// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
// ONB-057b: the workspace's own store is tested on its own; here, the
// plan made from the sample store unless a test says, built on the sample.
const storeSource = vi.hoisted(() => ({
  made: [] as unknown[][],
  plan: vi.fn<
    (db: unknown, job: unknown) => Promise<{ own: boolean; sample: boolean }>
  >(async () => ({ own: false, sample: true }))
}))
vi.mock('@/features/onboarding/store-source', async () => {
  const { sampleStoreFrom } = await import('./ports')
  return {
    planStore: storeSource.plan,
    storeForPlan: (db: unknown, plan: unknown, start: string) => {
      storeSource.made.push([db, plan, start])
      return sampleStoreFrom(start)
    }
  }
})
import { memoryFallbackLog } from '@/features/fallback/log'
import { InMemoryMemoryStore } from '@/features/agents/memory'
import { InMemoryRunLog, type AiCall } from '@/features/agents/runtime'
import { logger } from '@/lib/logger'
import { runEmailBuilds } from './worker'
import {
  buildEmail,
  builtEmail,
  type BuiltEmail,
  type PlannedEmail
} from './build'
import { maxEmailBytes } from './step-names'
import {
  fakeDraftPusher,
  type DraftPusher,
  type DraftResult
} from '@/lib/providers/klaviyo-draft'
import {
  sampleOffers,
  sampleOffersFrom,
  sampleStoreFrom,
  sampleStoreSource
} from './ports'

const tenant = '00000000-0000-4000-8000-000000000101'
const inDays = (n: number) => {
  const d = new Date()
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}
const planned: PlannedEmail = {
  date: inDays(2),
  time: '10:00',
  emailType: 'launch',
  angle: 'Meet the linen throw',
  products: [{ id: 'p-linen-throw', title: 'Linen throw' }],
  offer: null,
  audience: { id: 'sample-engaged', label: 'Engaged subscribers (sample)' }
}

type Call = { fn: string; args: Record<string, unknown> }
type Saved = {
  brand_offers?: Record<string, unknown>[]
  discount_codes?: Record<string, unknown>[]
  /** The plan's other builds' subjects (REL-AI). */
  email_builds?: Record<string, unknown>[]
  /** PICK-99: what the results sync read of this planned email's drafts. */
  klaviyo_email_results?: Record<string, unknown>[]
}
/**
 * A database that hands out the given steps, then nothing, and records
 * calls. A saved build step hands out the same build at its next step,
 * with the output saved (as `finish_email_step` does). `saved` is what the
 * owner saved in Settings (DSC-001's tables, read by the real
 * `SupabaseOfferSource`); 'error' makes that read fail.
 */
function fakeDb(
  steps: Record<string, unknown>[],
  fail: Record<string, { code: string }> = {},
  saved: Saved | 'error' = {}
) {
  const queue = [...steps]
  let claimed: Record<string, unknown> = {}
  const calls: Call[] = []
  const rpc = vi.fn(async (fn: string, args: Record<string, unknown> = {}) => {
    calls.push({ fn, args })
    if (fail[fn]) return { data: null, error: fail[fn] }
    if (fn === 'claim_email_build') {
      // The owner's click claims only its own build.
      const at = args.target ? queue.findIndex((s) => s.id === args.target) : 0
      const next = at >= 0 ? queue.splice(at, 1)[0] : undefined
      if (next) claimed = next
      return { data: next ? [next] : [], error: null }
    }
    if (fn === 'finish_email_step') {
      const order = ['sections', 'content', 'copy', 'design']
      const done = String(args.done)
      queue.unshift({
        ...claimed,
        step: order[order.indexOf(done) + 1],
        progress: {
          ...(claimed.progress as object),
          [done]: JSON.parse(JSON.stringify(args.output))
        }
      })
      return { data: order[order.indexOf(done) + 1], error: null }
    }
    return { data: fn === 'fail_email_step' ? 'retry' : null, error: null }
  })
  const from = (table: keyof Saved) => {
    const result =
      (saved === 'error' && table !== 'email_builds') ||
      (table === 'email_builds' && fail.email_builds)
        ? { data: null, error: { code: 'PGRST000' } }
        : { data: (saved !== 'error' && saved[table]) || [], error: null }
    const read =
      (method: string) =>
      (...args: unknown[]) => {
        if (table === 'email_builds')
          calls.push({ fn: `email_builds.${method}`, args: { args } })
        return query
      }
    const query: Record<string, unknown> = {
      eq: read('eq'),
      neq: read('neq'),
      or: read('or'),
      then: (
        done: (r: typeof result) => unknown,
        failed: (e: unknown) => unknown
      ) => Promise.resolve(result).then(done, failed)
    }
    return { select: read('select') }
  }
  return { db: { rpc, from } as never, calls }
}
const step = (over: Record<string, unknown> = {}) => ({
  id: 'build-1',
  tenant_id: tenant,
  state: 'build_queued',
  step: 'sections',
  progress: {},
  run_id: 'run-1',
  slot: 0,
  planned,
  email: null,
  push_key: 'key-1',
  timezone: 'Asia/Kathmandu',
  start_on: inDays(1),
  lease_token: 'lease-1',
  ...over
})
const built = async (): Promise<BuiltEmail> => {
  const result = await buildEmail(
    {
      planned,
      store: await sampleStoreSource.read(tenant),
      offers: sampleOffers
    },
    { tenantId: tenant, callerKey: 'x', fallbacks: memoryFallbackLog() }
  )
  if (!result.ok) throw new Error('sample build failed')
  return result.email
}
const failure = (calls: Call[]) =>
  calls.find((c) => c.fn === 'fail_email_step')?.args

describe('building and pushing (code-only, fake pusher)', () => {
  it('builds the email in four saved steps and stores it for the push', async () => {
    const { db, calls } = fakeDb([step()])
    expect(
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    ).toEqual({ ran: 4 })
    expect(
      calls.filter((c) => c.fn === 'finish_email_step').map((c) => c.args.done)
    ).toEqual(['sections', 'content', 'copy'])
    const finish = calls.find((c) => c.fn === 'finish_email_build')!
    expect(finish.args).toMatchObject({ build: 'build-1', lease: 'lease-1' })
    expect(finish.args.result).toMatchObject({
      sample: true,
      ai: false,
      approach: 'A',
      productIds: ['p-linen-throw']
    })
  })

  it('learns from the checks’ rejections after a finished build, for that workspace (LRN-002b)', async () => {
    const { db } = fakeDb([step()])
    const learn = vi.fn<(db: unknown, tenantId: string) => Promise<null>>(
      async () => null
    )
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog(), learn })
    expect(learn).toHaveBeenCalledOnce()
    expect(learn.mock.calls[0]![1]).toEqual(expect.any(String))
  })

  it('builds in the workspace’s own timezone', async () => {
    const { db, calls } = fakeDb([step()])
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    const email = calls.find((c) => c.fn === 'finish_email_build')!.args
      .result as BuiltEmail
    expect(
      new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Kathmandu',
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23'
      }).format(new Date(email.plannedSendAt))
    ).toBe('10:00')
  })

  it('pushes a built email as a draft, keyed by the planned email’s push key', async () => {
    const pusher = fakeDraftPusher()
    const email = await built()
    const { db, calls } = fakeDb([
      step({ state: 'push_queued', step: 'push', email })
    ])
    expect(await runEmailBuilds(db, { pusher })).toEqual({ ran: 1 })
    expect(pusher.calls).toEqual([
      expect.objectContaining({
        tenantId: tenant,
        idempotencyKey: 'key-1',
        sample: true,
        subject: email.subject,
        html: email.html,
        audienceId: 'sample-engaged'
      })
    ])
    expect(calls.find((c) => c.fn === 'finish_email_push')!.args).toEqual({
      build: 'build-1',
      lease: 'lease-1',
      campaign: 'sample-draft-key-1',
      sample: true
    })
  })

  describe('A versus B (EML-AB)', () => {
    const pair = async () => {
      const coded = await built()
      const email: BuiltEmail = {
        ...coded,
        approach: 'B',
        html: coded.html.replace('</body>', '<!-- designed --></body>'),
        designA: coded.html
      }
      return { coded, email }
    }
    const push = async (email: BuiltEmail, pusher: DraftPusher) => {
      const fallbacks = memoryFallbackLog()
      const db = fakeDb([step({ state: 'push_queued', step: 'push', email })])
      await runEmailBuilds(db.db, { pusher, fallbacks })
      return { calls: db.calls, fallbacks }
    }

    it('pushes the studio’s email and its coded design as one draft, half the audience each', async () => {
      const { coded, email } = await pair()
      const pusher = fakeDraftPusher()
      const { calls, fallbacks } = await push(email, pusher)
      expect(pusher.calls[0]!.variations).toEqual([
        { approach: 'A', html: coded.html },
        { approach: 'B', html: email.html }
      ])
      expect(calls.some((c) => c.fn === 'finish_email_push')).toBe(true)
      expect(fallbacks.entries()).toEqual([])
    })

    it('says so, once per planned email, when the draft could hold design A only; nothing on a failed push', async () => {
      const { email } = await pair()
      const { calls, fallbacks } = await push(
        email,
        fakeDraftPusher({ designs: 'A' })
      )
      expect(calls.some((c) => c.fn === 'finish_email_push')).toBe(true)
      expect(fallbacks.entries()).toEqual([
        expect.objectContaining({
          agent: 'ab-test',
          reasonCode: 'ab_one_design',
          reason: 'This email’s Klaviyo draft could not hold both designs.',
          fallback:
            'The draft in Klaviyo has the coded design only, with no A/B test.',
          dedupeKey: 'ab-test:key-1:one-design'
        })
      ])
      const failed = await push(email, {
        createDraft: async () => ({ ok: false, code: 'unavailable' })
      })
      expect(failed.fallbacks.entries()).toEqual([])
    })

    it('pushes one design alone: coded, designed without its coded design, or coded carrying a second', async () => {
      const { coded, email } = await pair()
      for (const one of [
        coded,
        { ...email, designA: undefined },
        { ...coded, designA: email.html }
      ]) {
        const single = fakeDraftPusher()
        await push(one, single)
        expect(single.calls[0]).not.toHaveProperty('variations')
      }
    })

    it('pushes the lab’s subject B on the one design as a second variation, and says so when the draft holds the first only (PIC-26 part 3b)', async () => {
      const { coded, email } = await pair()
      const tested: BuiltEmail = {
        ...coded,
        subjectB: 'Ready for the weekend?'
      }
      const pusher = fakeDraftPusher()
      const { fallbacks } = await push(tested, pusher)
      expect(pusher.calls[0]!.variations).toEqual([
        { approach: 'A', html: coded.html },
        { approach: 'B', html: coded.html, subject: 'Ready for the weekend?' }
      ])
      expect(fallbacks.entries()).toEqual([])
      const alone = await push(tested, fakeDraftPusher({ designs: 'A' }))
      expect(alone.fallbacks.entries()).toEqual([
        expect.objectContaining({
          agent: 'ab-test',
          reasonCode: 'ab_one_subject',
          reason: 'This email’s Klaviyo draft could not hold both subjects.',
          fallback:
            'The draft in Klaviyo has the first subject only, with no A/B test.',
          dedupeKey: 'ab-test:key-1:one-subject'
        })
      ])
      // One test an email: beside a design test, the designs only.
      const both = fakeDraftPusher()
      await push({ ...email, subjectB: 'Ready for the weekend?' }, both)
      expect(both.calls[0]!.variations).toEqual([
        { approach: 'A', html: coded.html },
        { approach: 'B', html: email.html }
      ])
    })

    it('pushes a text email with its own plain-text part, and a designed one without (TXT-001d)', async () => {
      const { coded } = await pair()
      const letter: BuiltEmail = {
        ...coded,
        format: 'text',
        text: 'Hi there,\n\n-- \n{{ organization.name }}\n'
      }
      const withText = fakeDraftPusher()
      await push(letter, withText)
      expect(withText.calls[0]!.text).toBe(letter.text)
      const without = fakeDraftPusher()
      await push(coded, without)
      expect(without.calls[0]).not.toHaveProperty('text')
    })

    it('fits both designs at Gmail’s size in what is stored', async () => {
      const { coded } = await pair()
      // Each design at the hard checks' most (Gmail's 102 kB less 10 kB),
      // as real markup (its quotes escaped when stored).
      const most = 102 * 1024 - 10 * 1024
      const big = (html: string) =>
        html.repeat(Math.ceil(most / html.length)).slice(0, most)
      const email: BuiltEmail = {
        ...coded,
        approach: 'B',
        html: big(coded.html),
        designA: big(coded.html)
      }
      expect(Buffer.byteLength(JSON.stringify(email))).toBeLessThanOrEqual(
        maxEmailBytes
      )
      expect(builtEmail.safeParse(email).success).toBe(true)
    })
  })

  it('runs the owner’s own build, then its push, and nothing else', async () => {
    const email = await built()
    const { db, calls } = fakeDb([
      step(),
      step({ state: 'push_queued', step: 'push', email }),
      step({ id: 'build-2' })
    ])
    expect(
      await runEmailBuilds(db, {
        build: 'build-1',
        fallbacks: memoryFallbackLog()
      })
    ).toEqual({ ran: 5 })
    // Four steps and the push, then nothing more of its own to claim.
    expect(calls.filter((c) => c.fn === 'claim_email_build')).toEqual(
      Array.from({ length: 6 }, () => ({
        fn: 'claim_email_build',
        args: { target: 'build-1' }
      }))
    )
  })

  it('stops at its deadline', async () => {
    const { db, calls } = fakeDb([step()])
    expect(
      await runEmailBuilds(db, { deadline: 1000, now: () => 2000 })
    ).toEqual({ ran: 0 })
    expect(calls).toEqual([])
  })
})

/** A whole build, with each step's saved output and the stored email. */
const fullRun = async () => {
  const { db, calls } = fakeDb([step()])
  await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
  const saved = Object.fromEntries(
    calls
      .filter((c) => c.fn === 'finish_email_step')
      .map((c) => [c.args.done as string, c.args.output])
  )
  const email = calls.find((c) => c.fn === 'finish_email_build')!.args
    .result as BuiltEmail
  return { saved, email }
}

describe('saved steps (REL-081)', () => {
  it('saves each step as plain data', async () => {
    const { saved } = await fullRun()
    expect(Object.keys(saved)).toEqual(['sections', 'content', 'copy'])
    for (const output of Object.values(saved))
      expect(JSON.parse(JSON.stringify(output))).toEqual(output)
  })

  it('resumes with the send time, offers and timezone the first step saved, and makes the same email as a straight build', async () => {
    // An offer email: the sample's CANDLE10, 10% off (the sample max is 20%).
    const offerEmail: PlannedEmail = {
      ...planned,
      emailType: 'offer',
      offer: { id: 'offer:CANDLE10', code: 'CANDLE10', percent: 10 }
    }
    const first = fakeDb([step({ planned: offerEmail })])
    await runEmailBuilds(first.db, { limit: 1, fallbacks: memoryFallbackLog() })
    const sections = first.calls.find((c) => c.fn === 'finish_email_step')!.args
      .output
    // Then the owner saves a 30% max (keeping the code) and moves the
    // workspace to another timezone, and the build goes on at its content
    // step: the email keeps the first step's rules and timezone.
    // The same code, percent and end as the first step saved.
    const saved = (
      sections as {
        rules: { codes: { code: string; expiresAt: string | null }[] }
      }
    ).rules.codes.find((c) => c.code === 'CANDLE10')!
    const candle = {
      id: '00000000-0000-4000-8000-0000000000c1',
      code: 'CANDLE10',
      percent: 10,
      expires_at: saved.expiresAt
    }
    const { db, calls } = fakeDb(
      [
        step({
          planned: offerEmail,
          step: 'content',
          progress: { sections },
          timezone: 'Pacific/Kiritimati'
        })
      ],
      {},
      {
        brand_offers: [{ max_discount_percent: 30, revision: 1 }],
        discount_codes: [candle]
      }
    )
    expect(
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    ).toEqual({ ran: 3 })
    const straight = await buildEmail(
      {
        planned: offerEmail,
        store: {
          ...(await sampleStoreFrom(inDays(1)).read(tenant)),
          timezone: 'Asia/Kathmandu'
        },
        offers: sampleOffersFrom(inDays(1))
      },
      { tenantId: tenant, callerKey: 'x', fallbacks: memoryFallbackLog() }
    )
    if (!straight.ok) throw new Error('straight build failed')
    const email = calls.find((c) => c.fn === 'finish_email_build')!.args
      .result as BuiltEmail
    expect(email).toEqual(straight.email)
    expect(email.code).toBe('CANDLE10')
    // REL-OFF: a 5% max saved halfway refuses the email instead (never two
    // versions of Settings, and never a code above the max now).
    const lowered = fakeDb(
      [step({ planned: offerEmail, step: 'content', progress: { sections } })],
      {},
      {
        brand_offers: [{ max_discount_percent: 5, revision: 1 }],
        discount_codes: [candle]
      }
    )
    await runEmailBuilds(lowered.db, { fallbacks: memoryFallbackLog() })
    expect(failure(lowered.calls)).toMatchObject({
      code: 'offer_unsafe',
      final: true
    })
  })

  it('builds from the store the plan was made from, read with its own database (ONB-057b)', async () => {
    const { db } = fakeDb([step()])
    storeSource.plan.mockClear()
    await runEmailBuilds(db, { limit: 1, fallbacks: memoryFallbackLog() })
    expect(storeSource.plan).toHaveBeenCalledWith(
      db,
      expect.objectContaining({ tenant_id: tenant, run_id: 'run-1' })
    )
    // The store the plan was made from, from the plan's first day.
    expect(storeSource.made.at(-1)).toEqual([
      db,
      { own: false, sample: true },
      inDays(1)
    ])
  })

  it('fails at once when the store was read another way since the plan was made (ONB-057b)', async () => {
    const sample = sampleStoreFrom(inDays(1))
    const own = {
      read: async (t: string) => ({ ...(await sample.read(t)), sample: false })
    }
    for (const [stores, plan] of [
      [own, { own: false, sample: true }],
      [sample, { own: true, sample: false }]
    ] as const) {
      storeSource.plan.mockResolvedValueOnce(plan)
      const { db, calls } = fakeDb([step()])
      await runEmailBuilds(db, { stores, fallbacks: memoryFallbackLog() })
      expect(failure(calls)).toMatchObject({
        code: 'plan_store_changed',
        final: true
      })
      expect(calls.some((c) => c.fn === 'finish_email_step')).toBe(false)
    }
  })

  it('never offers the sample’s codes on the workspace’s own store when nothing is saved (ONB-057b)', async () => {
    const offerEmail: PlannedEmail = {
      ...planned,
      emailType: 'offer',
      offer: { id: 'offer:CANDLE10', code: 'CANDLE10', percent: 10 }
    }
    const sample = sampleStoreFrom(inDays(1))
    const rules = async (own: boolean) => {
      storeSource.plan.mockResolvedValueOnce({ own, sample: !own })
      const { db, calls } = fakeDb([step({ planned: offerEmail })])
      await runEmailBuilds(db, {
        limit: 1,
        stores: {
          read: async (t) => ({ ...(await sample.read(t)), sample: !own })
        },
        fallbacks: memoryFallbackLog()
      })
      const saved = calls.find((c) => c.fn === 'finish_email_step')!.args
        .output as { rules: { maxDiscountPercent: number; codes: unknown[] } }
      return saved.rules
    }
    expect((await rules(false)).codes.length).toBeGreaterThan(0)
    expect(await rules(true)).toEqual({ maxDiscountPercent: 0, codes: [] })
  })

  it('reads the store with the plan’s own products, so an add-on it chose stays (ONB-202)', async () => {
    const sample = sampleStoreFrom(inDays(1))
    const read = vi.fn<typeof sample.read>((t) => sample.read(t))
    const { db } = fakeDb([step()])
    await runEmailBuilds(db, {
      limit: 1,
      stores: { read },
      fallbacks: memoryFallbackLog()
    })
    expect(read).toHaveBeenCalledWith(tenant, {
      keep: planned.products.map((p) => p.id)
    })
    expect(planned.products.length).toBeGreaterThan(0)
  })

  it('saves a step before the next one fails, and the retry starts at the failed step', async () => {
    let reads = 0
    const sample = sampleStoreFrom(inDays(1))
    const { db, calls } = fakeDb([step()])
    await runEmailBuilds(db, {
      stores: {
        read: async (t) => {
          if (++reads > 1) throw new Error('down')
          return sample.read(t)
        }
      },
      fallbacks: memoryFallbackLog()
    })
    const saved = calls.filter((c) => c.fn === 'finish_email_step')
    expect(saved.map((c) => c.args.done)).toEqual(['sections'])
    expect(failure(calls)).toMatchObject({ code: 'step_error', final: false })
    // The next claim brings the saved step: the build goes on from there.
    const retry = fakeDb([
      step({ step: 'content', progress: { sections: saved[0].args.output } })
    ])
    await runEmailBuilds(retry.db, { fallbacks: memoryFallbackLog() })
    expect(
      retry.calls
        .filter((c) => c.fn === 'finish_email_step')
        .map((c) => c.args.done)
    ).toEqual(['content', 'copy'])
    expect(retry.calls.some((c) => c.fn === 'finish_email_build')).toBe(true)
  })

  it('tries a step again when its save is lost, and a step it does not know (an app newer than the database)', async () => {
    for (const error of [{ code: 'PT409' }, {}]) {
      const { db, calls } = fakeDb([step()], {
        finish_email_step: error as never
      })
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
      expect(failure(calls)).toMatchObject({ code: 'step_error', final: false })
    }
    for (const s of [step({ step: 'review' }), step({ step: undefined })]) {
      const { db, calls } = fakeDb([s])
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
      expect(failure(calls)).toMatchObject({
        code: 'step_unknown',
        final: false
      })
    }
  })

  it('fails at once for a saved step that cannot be read, or a store that changed between sample and real data', async () => {
    const { saved } = await fullRun()
    for (const [s, code] of [
      [step({ step: 'design', progress: {} }), 'step_progress_invalid'],
      [
        step({ step: 'copy', progress: { content: { sections: 'x' } } }),
        'step_progress_invalid'
      ],
      [step({ step: 'content', progress: null }), 'step_progress_invalid'],
      [
        step({
          step: 'copy',
          progress: {
            sections: { ...(saved.sections as object), sample: false }
          }
        }),
        'store_changed'
      ]
    ] as const) {
      const { db, calls } = fakeDb([s])
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
      expect(failure(calls), code).toMatchObject({ code, final: true })
    }
  })

  it('stores a code it has no words for as step_error, and logs the code (REL-084)', async () => {
    const error = vi.spyOn(logger, 'error').mockImplementation(() => {})
    const { db, calls } = fakeDb([step()])
    await runEmailBuilds(db, {
      stores: { read: async () => Promise.reject({ code: 'something_new' }) },
      fallbacks: memoryFallbackLog()
    })
    expect(failure(calls)).toMatchObject({ code: 'step_error', final: false })
    expect(error).toHaveBeenCalledWith(
      'Email build step threw',
      expect.objectContaining({ code: 'something_new' })
    )
    error.mockRestore()
  })

  it('gives the copy step the plan’s other subjects, so this email’s differs (REL-AI)', async () => {
    const { saved } = await fullRun()
    const own = (saved.copy as { draft: { subject: string } }).draft.subject
    const { db, calls } = fakeDb(
      [
        step({
          step: 'copy',
          progress: { sections: saved.sections, content: saved.content }
        })
      ],
      {},
      { email_builds: [{ built: own, saved: null }] }
    )
    await runEmailBuilds(db, { limit: 1, fallbacks: memoryFallbackLog() })
    const copy = calls.find((c) => c.fn === 'finish_email_step')!.args
      .output as { draft: { subject: string } }
    expect(copy.draft.subject).not.toBe(own)
  })

  it('counts another email’s subject B as taken: half its audience gets it (PIC-26 part 3b)', async () => {
    const { saved } = await fullRun()
    const own = (saved.copy as { draft: { subject: string } }).draft.subject
    for (const taken of [
      { built: null, saved: null, builtB: own },
      { built: null, saved: null, savedB: own }
    ]) {
      const { db, calls } = fakeDb(
        [
          step({
            step: 'copy',
            progress: { sections: saved.sections, content: saved.content }
          })
        ],
        {},
        { email_builds: [taken] }
      )
      await runEmailBuilds(db, { limit: 1, fallbacks: memoryFallbackLog() })
      const copy = calls.find((c) => c.fn === 'finish_email_step')!.args
        .output as { draft: { subject: string } }
      expect(copy.draft.subject).not.toBe(own)
    }
  })

  it('reads the plan’s other subjects once, at the copy step, from this plan only (REL-AI)', async () => {
    const { db, calls } = fakeDb([step()])
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    expect(
      calls
        .filter((c) => c.fn.startsWith('email_builds.'))
        .map((c) => [c.fn, ...(c.args.args as unknown[])])
    ).toEqual([
      // DST-002b: the build's mode (UI-USE: and its chosen email), once,
      // at the sections step.
      ['email_builds.select', 'mode,reference_id,upload_id'],
      ['email_builds.eq', 'id', 'build-1'],
      ['email_builds.eq', 'tenant_id', tenant],
      [
        'email_builds.select',
        'built:email->>subject,saved:progress->copy->draft->>subject,letter:progress->copy->letter->>subject,builtB:email->>subjectB,savedB:progress->copy->subjectLab->b->>subject'
      ],
      ['email_builds.eq', 'tenant_id', tenant],
      ['email_builds.eq', 'run_id', 'run-1'],
      ['email_builds.neq', 'slot', 0],
      ['email_builds.or', 'state.neq.failed,email.not.is.null']
    ])
  })

  it('reads the inbox for a build the owner asked to copy, and keeps its reference (DST-002b)', async () => {
    const { db, calls } = fakeDb(
      [step()],
      {},
      { email_builds: [{ mode: 'copy' }] }
    )
    const read: string[] = []
    await runEmailBuilds(db, {
      limit: 1,
      fallbacks: memoryFallbackLog(),
      references: async (tenantId) => {
        read.push(tenantId)
        return {
          emails: [
            {
              id: 'ref-1',
              brandId: 'pine',
              brand: 'Pine & Co',
              synthetic: true,
              subject: 'The cedar sale',
              industry: 'home',
              emailType: 'launch',
              angle: null,
              receivedAt: new Date(Date.now() - 86_400_000).toISOString(),
              winner: false,
              sections: [
                { blockType: 'hero_product', height: 600 },
                { blockType: 'product_feature', height: 500 },
                { blockType: 'text', height: 200 }
              ]
            }
          ],
          followed: new Set<string>()
        }
      }
    })
    expect(read).toEqual([tenant])
    const done = calls.find((c) => c.fn === 'finish_email_step')!.args
    expect(done.done).toBe('sections')
    const output = done.output as {
      layout: { mode: string }
      reference?: { emailId: string; mode: string }
    }
    expect(output.layout.mode).toBe('copy')
    expect(output.reference).toMatchObject({ emailId: 'ref-1', mode: 'copy' })
  })

  it('makes a Copy build all the way to its email, following its reference', async () => {
    const { db, calls } = fakeDb(
      [step()],
      {},
      { email_builds: [{ mode: 'copy' }] }
    )
    await runEmailBuilds(db, {
      fallbacks: memoryFallbackLog(),
      references: async () => ({
        emails: [
          {
            id: 'ref-1',
            brandId: 'pine',
            brand: 'Pine & Co',
            synthetic: true,
            subject: 'The cedar launch',
            industry: 'home',
            emailType: 'launch',
            angle: null,
            receivedAt: new Date(Date.now() - 86_400_000).toISOString(),
            winner: false,
            sections: [
              { blockType: 'announcement_bar', height: 40 },
              { blockType: 'hero_product', height: 600 },
              { blockType: 'text', height: 200 },
              { blockType: 'product_feature', height: 500 },
              { blockType: 'cta', height: 120 },
              { blockType: 'footer', height: 200 }
            ]
          }
        ],
        followed: new Set<string>()
      })
    })
    expect(failure(calls)).toBeUndefined()
    const sections = calls.find(
      (c) => c.fn === 'finish_email_step' && c.args.done === 'sections'
    )!.args.output as { layout: { mode: string }; reference?: object }
    expect(sections.layout.mode).toBe('copy')
    expect(sections.reference).toMatchObject({ emailId: 'ref-1' })
    expect(calls.find((c) => c.fn === 'finish_email_build')).toBeDefined()
  })

  it('follows the inspiration email the owner chose, read by its id (UI-USE)', async () => {
    const { db, calls } = fakeDb(
      [step()],
      {},
      { email_builds: [{ mode: 'copy', reference_id: 'chosen' }] }
    )
    const asked: (string | undefined)[] = []
    const email = (id: string, emailType: string) => ({
      id,
      brandId: 'pine',
      brand: 'Pine & Co',
      synthetic: true,
      subject: `Email ${id}`,
      industry: 'home',
      emailType,
      angle: null,
      receivedAt: new Date(Date.now() - 86_400_000).toISOString(),
      winner: false,
      sections: [
        { blockType: 'hero_product', height: 600 },
        { blockType: 'product_feature', height: 500 },
        { blockType: 'text', height: 200 }
      ]
    })
    await runEmailBuilds(db, {
      limit: 1,
      fallbacks: memoryFallbackLog(),
      references: async (_tenant, chosen) => {
        asked.push(chosen)
        // The build's own pick would be `match` (the same kind of email).
        return {
          emails: [email('match', 'launch'), email('chosen', 'story')],
          followed: new Set<string>()
        }
      }
    })
    expect(asked).toEqual(['chosen'])
    const done = calls.find((c) => c.fn === 'finish_email_step')!.args
    expect(done.output).toMatchObject({
      layout: { mode: 'copy' },
      reference: { emailId: 'chosen', mode: 'copy' }
    })
  })

  it('goes on without a choice while the column is not there yet (UI-USE)', async () => {
    // 42703: the app went live before the migration that adds the column.
    let reads = 0
    const { db: base } = fakeDb([step()])
    const db = {
      rpc: (base as { rpc: unknown }).rpc,
      from: (table: string) => {
        const answer = () =>
          table !== 'email_builds'
            ? { data: [], error: null }
            : reads++ === 0
              ? { data: null, error: { code: '42703' } }
              : { data: [{ mode: 'copy' }], error: null }
        const query: Record<string, unknown> = {}
        for (const m of ['select', 'eq', 'neq', 'or']) query[m] = () => query
        query.then = (done: (r: unknown) => unknown) =>
          Promise.resolve(answer()).then(done)
        return query
      }
    }
    const asked: (string | undefined)[] = []
    await runEmailBuilds(db as never, {
      limit: 1,
      fallbacks: memoryFallbackLog(),
      references: async (_tenant, chosen) => {
        asked.push(chosen)
        return { emails: [], followed: new Set<string>() }
      }
    })
    expect(asked).toEqual([undefined])
  })

  it('tries the step again when the build’s mode cannot be read, and saves nothing', async () => {
    const { db, calls } = fakeDb([step()], {
      email_builds: { code: 'PGRST000' }
    })
    await runEmailBuilds(db, { limit: 1, fallbacks: memoryFallbackLog() })
    expect(failure(calls)).toMatchObject({ final: false })
    expect(calls.some((c) => c.fn === 'finish_email_step')).toBe(false)
  })

  it('reads no inbox for a build made from scratch', async () => {
    const { db } = fakeDb([step()], {}, { email_builds: [{ mode: 'scratch' }] })
    let read = false
    await runEmailBuilds(db, {
      limit: 1,
      fallbacks: memoryFallbackLog(),
      references: async () => {
        read = true
        return { emails: [], followed: new Set<string>() }
      }
    })
    expect(read).toBe(false)
  })

  it('tries the copy step again when the plan’s subjects cannot be read', async () => {
    const { saved } = await fullRun()
    const { db, calls } = fakeDb(
      [
        step({
          step: 'copy',
          progress: { sections: saved.sections, content: saved.content }
        })
      ],
      { email_builds: { code: 'PGRST000' } }
    )
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    expect(failure(calls)).toMatchObject({ code: 'step_error', final: false })
  })

  it('fails at once when every subject it could use is taken (planning again helps, not a retry)', async () => {
    const { db, calls } = fakeDb([step()])
    const sample = sampleStoreFrom(inDays(1))
    await runEmailBuilds(db, {
      stores: {
        read: async (t) => {
          const s = await sample.read(t)
          return { ...s, brand: { ...s.brand, name: 'Shop {{ x }}' } }
        }
      },
      fallbacks: memoryFallbackLog()
    })
    expect(failure(calls)).toMatchObject({ final: true })
    expect(['subject_taken', 'copy_failed']).toContain(failure(calls)!.code)
  })

  it('tries the copy step again when the database finds its subject taken by another email of the plan (REL-AI1b)', async () => {
    const { saved } = await fullRun()
    const { db, calls } = fakeDb(
      [
        step({
          step: 'copy',
          progress: { sections: saved.sections, content: saved.content }
        })
      ],
      {
        finish_email_step: { code: 'PT409', details: 'subject_taken' } as never
      }
    )
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    expect(failure(calls)).toMatchObject({
      code: 'subject_taken',
      final: false
    })
  })

  it('fails at once when the database refuses a step’s output', async () => {
    const { db, calls } = fakeDb([step()], {
      finish_email_step: { code: '22023' }
    })
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    expect(failure(calls)).toMatchObject({
      code: 'step_output_invalid',
      final: true
    })
  })

  it('logs a step that runs past its time budget', async () => {
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {})
    let clock = 0
    const { db } = fakeDb([step()])
    await runEmailBuilds(db, {
      limit: 1,
      now: () => (clock += 60_000),
      fallbacks: memoryFallbackLog()
    })
    expect(warn).toHaveBeenCalledWith(
      'Email build step ran long',
      expect.objectContaining({ build: 'build-1', step: 'sections' })
    )
    warn.mockRestore()
  })
})

describe('the agent path (REL-AI part 2)', () => {
  const answer = (content: unknown) =>
    ({
      ok: true,
      content,
      provider: 'gemini',
      model: 'test',
      costMicro: 0,
      inputTokens: 1,
      outputTokens: 1,
      settled: true
    }) as const
  const agentsWith = (ai: AiCall) => ({
    memory: new InMemoryMemoryStore(),
    log: new InMemoryRunLog(),
    ai
  })
  const built = (calls: Call[]) =>
    calls.find((c) => c.fn === 'finish_email_build')!.args.result as BuiltEmail

  it('stays on code by default, even with a Gemini key, while the owner’s switch is off', async () => {
    vi.stubEnv('GEMINI_API_KEY', 'k')
    vi.stubEnv('AI_DEFAULT_PROVIDER', '')
    vi.stubEnv('EMAIL_BUILD_AGENTS', 'off')
    try {
      const { db, calls } = fakeDb([step()])
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
      const sections = calls.find(
        (c) => c.fn === 'finish_email_step' && c.args.done === 'sections'
      )!.args.output as { layout: { source: string } }
      expect(sections.layout.source).toBe('code')
      expect(built(calls).ai).toBe(false)
    } finally {
      vi.unstubAllEnvs()
    }
  })

  it('with the agents on, starts a step only while a whole step fits before the deadline', async () => {
    const ai = vi.fn<AiCall>(async () => ({ ok: false, code: 'cap_reached' }))
    const { db, calls } = fakeDb([step()])
    let clock = 0
    await runEmailBuilds(db, {
      agents: agentsWith(ai),
      deadline: 40_000,
      now: () => clock,
      fallbacks: memoryFallbackLog()
    })
    // 40 s left is less than a whole step: nothing is claimed.
    expect(calls.some((c) => c.fn === 'claim_email_build')).toBe(false)
    clock = 0
    const roomy = fakeDb([step()])
    await runEmailBuilds(roomy.db, {
      agents: agentsWith(ai),
      deadline: 60_000,
      limit: 1,
      now: () => clock,
      fallbacks: memoryFallbackLog()
    })
    expect(roomy.calls.some((c) => c.fn === 'claim_email_build')).toBe(true)
  })

  it('uses the Section planner’s plan when the agents are on, and says the email was made with AI', async () => {
    const { saved } = await fullRun()
    const plan = (
      saved.sections as {
        layout: { sections: { variantId: string; purpose: string }[] }
      }
    ).layout.sections.map((s) => ({
      variantId: s.variantId,
      purpose: s.purpose
    }))
    let first = true
    const ai = vi.fn<AiCall>(async () => {
      if (!first) return { ok: false, code: 'cap_reached' }
      first = false
      return answer({ sections: plan })
    })
    const { db, calls } = fakeDb([step()])
    await runEmailBuilds(db, {
      agents: agentsWith(ai),
      fallbacks: memoryFallbackLog()
    })
    expect(ai.mock.calls[0][0]).toMatchObject({
      tenantId: tenant,
      purpose: 'copy'
    })
    const sections = calls.find(
      (c) => c.fn === 'finish_email_step' && c.args.done === 'sections'
    )!.args.output as { layout: { source: string } }
    expect(sections.layout.source).toBe('agent')
    expect(built(calls).ai).toBe(true)
  })

  it('gives a busy Copywriter’s email plain words now, with the reason, and passes the claim’s time (REL-AI part 2b)', async () => {
    const { saved } = await fullRun()
    const ai = vi.fn<AiCall>(async (call) =>
      call.callerKey.startsWith('copywriter:')
        ? { ok: false, code: 'rate_limited', retryAfterSeconds: 20 }
        : { ok: false, code: 'setup_required' }
    )
    const fallbacks = memoryFallbackLog()
    const { db, calls } = fakeDb([
      step({
        step: 'copy',
        progress: { sections: saved.sections, content: saved.content }
      })
    ])
    await runEmailBuilds(db, { agents: agentsWith(ai), fallbacks, limit: 1 })
    expect(failure(calls)).toBeUndefined()
    const copy = calls.find(
      (c) => c.fn === 'finish_email_step' && c.args.done === 'copy'
    )!.args.output as { written?: boolean }
    expect(copy.written).toBeUndefined()
    expect(
      fallbacks.entries().find((e) => e.reasonCode === 'copy_ai_busy')
    ).toMatchObject({
      agent: 'copy-inspectors',
      fallback: 'Used plain copy: the facts only, in the locked sections.'
    })
  })

  it('still builds on code’s choices, logged, when the agents cannot answer', async () => {
    const ai = vi.fn<AiCall>(async () => ({ ok: false, code: 'cap_reached' }))
    const fallbacks = memoryFallbackLog()
    const { db, calls } = fakeDb([step()])
    await runEmailBuilds(db, { agents: agentsWith(ai), fallbacks })
    expect(ai).toHaveBeenCalled()
    expect(built(calls)).toMatchObject({ ai: false, copy: 'plain' })
    expect(
      fallbacks.entries().some((e) => e.reasonCode.startsWith('sections_'))
    ).toBe(true)
  })
})

describe('the offers a build uses', () => {
  // The plan chose the sample code CANDLE10 (10% off; the sample max is 20%).
  const offerStep = () =>
    step({
      planned: {
        ...planned,
        emailType: 'offer',
        offer: { id: 'offer:CANDLE10', code: 'CANDLE10', percent: 10 }
      }
    })
  const builtWith = async (saved: Saved | 'error') => {
    const { db, calls } = fakeDb([offerStep()], {}, saved)
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    return calls.find((c) => c.fn === 'finish_email_build')!.args
      .result as BuiltEmail
  }
  const code = (over: Record<string, unknown> = {}) => ({
    id: '00000000-0000-4000-8000-0000000000c1',
    code: 'CANDLE10',
    percent: 10,
    expires_at: null,
    ...over
  })

  it('uses what the owner saved, even while the store is the sample store', async () => {
    // The owner's max is 5%, so the planned 10% code is not offered.
    const email = await builtWith({
      brand_offers: [{ max_discount_percent: 5, revision: 1 }],
      discount_codes: [code()]
    })
    expect(email.sample).toBe(true)
    expect(email.code).toBeNull()
    expect(email.html).not.toContain('CANDLE10')
    // Found in the owner's codes, then refused by the owner's max.
    expect(email.changes).toContain('offer_above_max')
    // The owner's own CANDLE10 is 15% off: the email says 15%, not the sample's 10%.
    const own = await builtWith({
      brand_offers: [{ max_discount_percent: 20, revision: 2 }],
      discount_codes: [code({ percent: 15 })]
    })
    expect(own.code).toBe('CANDLE10')
    expect(own.html).toContain('15%')
    expect(own.html).not.toContain('10%')
    // A saved code with no max saved yet: no discount (DSC-001), not the sample.
    const codesOnly = await builtWith({ discount_codes: [code()] })
    expect(codesOnly.code).toBeNull()
  })

  it('uses the sample offers only when the owner has saved nothing', async () => {
    const email = await builtWith({})
    expect(email.code).toBe('CANDLE10')
    expect(email.html).toContain('CANDLE10')
  })

  it('tries an offer email again, never with the sample or no discount, when the saved offers cannot be read (REL-084)', async () => {
    const { db, calls } = fakeDb([offerStep()], {}, 'error')
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    // Its 3 tries (a minute apart) then fail it with plain words.
    expect(failure(calls)).toMatchObject({
      code: 'offers_unreadable',
      final: false
    })
    expect(calls.some((c) => c.fn === 'finish_email_step')).toBe(false)
    expect(calls.some((c) => c.fn === 'finish_email_build')).toBe(false)
  })

  it('makes an email without an offer even when the saved offers cannot be read', async () => {
    const { db, calls } = fakeDb([step()], {}, 'error')
    await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
    const email = calls.find((c) => c.fn === 'finish_email_build')!.args
      .result as BuiltEmail
    expect(email.code).toBeNull()
    expect(email.html).not.toContain('CANDLE10')
  })
})

describe('failed steps', () => {
  it('never push over a draft the owner scheduled, sent, deleted, cancelled or changed in Klaviyo (PICK-99)', async () => {
    const email = await built()
    for (const reason of [
      'edited_in_klaviyo',
      'scheduled_in_klaviyo',
      'sent_in_klaviyo',
      'deleted_in_klaviyo',
      'cancelled_in_klaviyo'
    ] as const) {
      const createDraft = vi.fn<DraftPusher['createDraft']>()
      const klaviyoState = vi.fn(async () => reason)
      const { db, calls } = fakeDb([
        step({ state: 'push_queued', step: 'push', email })
      ])
      await runEmailBuilds(db, { pusher: { createDraft }, klaviyoState })
      expect(klaviyoState).toHaveBeenCalledWith(tenant, 'key-1')
      expect(failure(calls)).toMatchObject({
        code: `klaviyo_refused_${reason}`,
        final: true
      })
      expect(createDraft).not.toHaveBeenCalled()
      expect(calls.some((c) => c.fn === 'finish_email_push')).toBe(false)
    }
  })

  it('reads what the sync saw of the same push key, and pushes a draft still as GROS left it (PICK-99)', async () => {
    const email = await built()
    const edited = fakeDb(
      [step({ state: 'push_queued', step: 'push', email })],
      {},
      {
        klaviyo_email_results: [
          { status: 'draft', changed: false, design_changed: true }
        ]
      }
    )
    const pusher = fakeDraftPusher()
    await runEmailBuilds(edited.db, { pusher })
    expect(failure(edited.calls)).toMatchObject({
      code: 'klaviyo_refused_edited_in_klaviyo',
      final: true
    })
    expect(pusher.calls).toHaveLength(0)
    const untouched = fakeDb(
      [step({ state: 'push_queued', step: 'push', email })],
      {},
      {
        klaviyo_email_results: [
          { status: 'draft', changed: false, design_changed: false }
        ]
      }
    )
    await runEmailBuilds(untouched.db, { pusher })
    expect(pusher.calls).toHaveLength(1)
    expect(untouched.calls.some((c) => c.fn === 'finish_email_push')).toBe(true)
  })

  it('a push whose Klaviyo state cannot be read waits for the next try (PICK-99)', async () => {
    const email = await built()
    const createDraft = vi.fn<DraftPusher['createDraft']>()
    const { db, calls } = fakeDb([
      step({ state: 'push_queued', step: 'push', email })
    ])
    await runEmailBuilds(db, {
      pusher: { createDraft },
      klaviyoState: async () => {
        throw Object.assign(new Error('down'), { code: 'PGRST000' })
      }
    })
    expect(failure(calls)).toMatchObject({ final: false })
    expect(createDraft).not.toHaveBeenCalled()
  })

  it('never push an email whose code no longer works with Settings, and try again when Settings cannot be read (REL-OFF)', async () => {
    const email = { ...(await built()), code: 'CANDLE10' }
    const createDraft = vi.fn<DraftPusher['createDraft']>()
    const pusher: DraftPusher = { createDraft }
    const switchedOff = fakeDb([
      step({ state: 'push_queued', step: 'push', email })
    ])
    await runEmailBuilds(switchedOff.db, {
      pusher,
      offers: { offers: async () => ({ maxDiscountPercent: 20, codes: [] }) }
    })
    expect(failure(switchedOff.calls)).toMatchObject({
      code: 'offer_unsafe',
      final: true
    })
    const unreadable = fakeDb([
      step({ state: 'push_queued', step: 'push', email })
    ])
    await runEmailBuilds(unreadable.db, {
      pusher,
      offers: {
        offers: async () => {
          throw new Error('down')
        }
      }
    })
    expect(failure(unreadable.calls)).toMatchObject({
      code: 'offers_unreadable',
      final: false
    })
    // Removed and added again at 5%: the email still says 10%.
    const shown = fakeDb([
      step({
        state: 'push_queued',
        step: 'push',
        email: { ...email, offer: { percent: 10, expiresAt: null } }
      })
    ])
    await runEmailBuilds(shown.db, {
      pusher,
      offers: {
        offers: async () => ({
          maxDiscountPercent: 20,
          codes: [{ code: 'CANDLE10', percent: 5, expiresAt: null }]
        })
      }
    })
    expect(failure(shown.calls)).toMatchObject({
      code: 'offer_unsafe',
      final: true
    })
    expect(createDraft).not.toHaveBeenCalled()
  })

  it('never store an email whose code is not a working one: final, and nothing is pushed (REL-OFF)', async () => {
    const { saved } = await fullRun()
    const copy = JSON.parse(JSON.stringify(saved.copy))
    copy.draft.code = 'NOT-A-CODE'
    const createDraft = vi.fn<DraftPusher['createDraft']>()
    const { db, calls } = fakeDb([
      step({
        step: 'design',
        progress: {
          sections: saved.sections,
          content: saved.content,
          copy
        }
      })
    ])
    await runEmailBuilds(db, { pusher: { createDraft } })
    expect(failure(calls)).toMatchObject({ code: 'offer_unsafe', final: true })
    expect(calls.some((c) => c.fn === 'finish_email_build')).toBe(false)
    expect(createDraft).not.toHaveBeenCalled()
  })

  it('wait as long as a busy Klaviyo asks, and fail at once when it refuses', async () => {
    const email = await built()
    for (const [result, args] of [
      [
        { ok: false, code: 'rate_limited', retryAfterSeconds: 90 },
        { code: 'klaviyo_rate_limited', final: false, retry_after_seconds: 90 }
      ],
      [
        { ok: false, code: 'unavailable' },
        { code: 'klaviyo_unavailable', final: false }
      ],
      // Klaviyo's own refusal of a request: no reason.
      [
        { ok: false, code: 'rejected', checks: ['images'] },
        { code: 'klaviyo_rejected', final: true }
      ],
      // REL-084c: the app's own check: this build keeps its reason.
      [
        {
          ok: false,
          code: 'rejected',
          checks: ['images'],
          reason: 'image_refused'
        },
        { code: 'klaviyo_refused_image_refused', final: true }
      ],
      [
        { ok: false, code: 'rejected', reason: 'something_new' },
        { code: 'klaviyo_rejected', final: true }
      ],
      [
        { ok: false, code: 'auth' },
        { code: 'klaviyo_auth', final: true }
      ]
    ] as [DraftResult, Record<string, unknown>][]) {
      const pusher: DraftPusher = { createDraft: async () => result }
      const { db, calls } = fakeDb([
        step({ state: 'push_queued', step: 'push', email })
      ])
      await runEmailBuilds(db, { pusher })
      expect(failure(calls)).toEqual({
        build: 'build-1',
        lease: 'lease-1',
        ...args
      })
      expect(calls.some((c) => c.fn === 'finish_email_push')).toBe(false)
    }
  })

  it('are tried again when the store cannot be read or the pusher throws', async () => {
    const one = fakeDb([step()])
    await runEmailBuilds(one.db, {
      stores: { read: async () => Promise.reject(new Error('down')) }
    })
    expect(failure(one.calls)).toMatchObject({
      code: 'step_error',
      final: false
    })
    const two = fakeDb([
      step({ state: 'push_queued', step: 'push', email: await built() })
    ])
    await runEmailBuilds(two.db, {
      pusher: {
        createDraft: async () => {
          throw new Error('bug')
        }
      }
    })
    expect(failure(two.calls)).toMatchObject({
      code: 'step_error',
      final: false
    })
  })

  it('fail at once for bad stored data or an email that cannot be built', async () => {
    const cases = [
      [step({ planned: { date: 'soon' } }), 'planned_email_invalid'],
      [
        step({ state: 'push_queued', step: 'push', email: { subject: 's' } }),
        'built_email_invalid'
      ],
      [
        // Melbourne's clock skips 02:00 to 03:00 that day.
        step({
          planned: { ...planned, date: '2027-10-03', time: '02:30' },
          timezone: 'Australia/Melbourne',
          start_on: '2027-09-30'
        }),
        'slot_time_invalid'
      ],
      // REL-DAT: a day outside its plan's 15 days, and a send time passed.
      [
        step({ planned: { ...planned, date: inDays(30) } }),
        'slot_outside_plan'
      ],
      [
        step({ planned: { ...planned, date: inDays(2) }, start_on: inDays(3) }),
        'slot_outside_plan'
      ],
      [
        step({
          planned: { ...planned, date: inDays(-1), time: '09:00' },
          start_on: inDays(-1)
        }),
        'send_time_passed'
      ]
    ] as const
    for (const [s, code] of cases) {
      const { db, calls } = fakeDb([s])
      await runEmailBuilds(db, { fallbacks: memoryFallbackLog() })
      expect(failure(calls), code).toMatchObject({ code, final: true })
    }
  })

  it('fail at once when the database refuses the built email, and retry a lost draft record with the same key', async () => {
    const one = fakeDb([step()], { finish_email_build: { code: '22023' } })
    await runEmailBuilds(one.db, { fallbacks: memoryFallbackLog() })
    expect(failure(one.calls)).toMatchObject({
      code: 'built_email_invalid',
      final: true
    })
    const pusher = fakeDraftPusher()
    const two = fakeDb(
      [step({ state: 'push_queued', step: 'push', email: await built() })],
      {
        finish_email_push: { code: 'PT409' }
      }
    )
    await runEmailBuilds(two.db, { pusher })
    expect(failure(two.calls)).toMatchObject({ final: false })
    expect(pusher.calls[0].idempotencyKey).toBe('key-1')
  })

  it('stop the call when a claim fails', async () => {
    const { db } = fakeDb([step()], { claim_email_build: { code: '42501' } })
    await expect(runEmailBuilds(db)).rejects.toMatchObject({ code: '42501' })
  })
})
