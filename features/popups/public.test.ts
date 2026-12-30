import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/logger', () => ({ logger: { warn: vi.fn(), info: vi.fn() } }))

import { createHash } from 'node:crypto'
const {
  connection,
  corsHeaders,
  groupParam,
  keptAnswers,
  popupConfig,
  popupEvent,
  popupSignup,
  popupStoreConfig,
  visitorKey
} = await import('./public')
const { fakeSubscriber, klaviyoSubscriber } = await import('./subscribe')

const id = 'gp_0123456789abcdef0123456789abcdef'
const shop = 'https://shop.example.com'

const payload = (extra: Record<string, unknown> = {}) => ({
  markup: '<div class="gros-root">Hi</div>',
  styles: '.gros-root{color:red}',
  display: { delaySeconds: 5 },
  origins: [shop],
  reward: { codeId: 'c1', code: 'WELCOME10', percent: 10 },
  list: { id: 'LIST1', name: 'Newsletter', optIn: 'double' },
  sms: { enabled: false },
  privacyUrl: 'https://shop.example.com/privacy',
  consentText: 'I agree to get emails.',
  smsConsentText: null,
  teaserLabel: 'Get 10% off',
  primary: '#0b7a3b',
  onPrimary: '#ffffff',
  ...extra
})

type Call = { fn: string; args: Record<string, unknown> }
function fakeDb(options: {
  config?: unknown
  signup?: { data?: unknown; error?: { code: string } | null }
  event?: unknown
  phone?: { data?: unknown; error?: { code: string } | null }
  promise?: { data?: unknown; error?: { code: string } | null }
}) {
  const calls: Call[] = []
  return {
    calls,
    rpc(fn: string, args: Record<string, unknown>) {
      calls.push({ fn, args })
      if (fn === 'popup_public_config')
        return Promise.resolve({ data: options.config ?? null, error: null })
      if (fn === 'record_popup_signup')
        return Promise.resolve({
          data: options.signup?.data ?? null,
          error: options.signup?.error ?? null
        })
      if (fn === 'add_popup_signup_phone')
        return Promise.resolve({
          data: options.phone?.data ?? null,
          error: options.phone?.error ?? null
        })
      if (fn === 'popup_offer_test_promise')
        return Promise.resolve({
          data: options.promise?.data ?? null,
          error: options.promise?.error ?? null
        })
      if (fn === 'record_popup_event')
        return Promise.resolve({ data: options.event ?? true, error: null })
      return Promise.resolve({ data: null, error: null })
    }
  }
}
const live = (extra: Record<string, unknown> = {}) => ({
  tenant: 't1',
  popup: 'p1',
  revision: 3,
  payload: payload(extra)
})
const form = (extra: Record<string, unknown> = {}) => ({
  submissionId: '00000000-0000-4000-8000-0000000051a1',
  email: 'Ana@Example.com',
  phone: null,
  smsConsent: false,
  ...extra
})

describe('the storefront config', () => {
  it('answers only an allowed website', async () => {
    const db = fakeDb({ config: live() })
    const ok = await popupConfig(db, id, shop)
    expect(ok.status).toBe(200)
    const body = ok.body as Record<string, unknown>
    expect(body.document).toContain('<!doctype html>')
    expect(JSON.stringify(body)).not.toContain('WELCOME10')
    expect(JSON.stringify(body)).not.toContain('LIST1')
    expect((await popupConfig(db, id, 'https://evil.example.com')).status).toBe(
      404
    )
    expect((await popupConfig(db, id, null)).status).toBe(404)
  })

  it('refuses a malformed id without reading the database', async () => {
    const db = fakeDb({ config: live() })
    expect((await popupConfig(db, "gp_x' or 1=1", shop)).status).toBe(404)
    expect(db.calls).toHaveLength(0)
  })

  it('shows nothing for a paused popup', async () => {
    expect((await popupConfig(fakeDb({ config: null }), id, shop)).status).toBe(
      404
    )
  })

  it('sends CORS only for the asking website, without cookies', () => {
    const h = corsHeaders(shop)
    expect(h['access-control-allow-origin']).toBe(shop)
    expect(h).not.toHaveProperty('access-control-allow-credentials')
    expect(corsHeaders(null)).not.toHaveProperty('access-control-allow-origin')
  })
})

describe('views', () => {
  it('counts one view per visitor per day', async () => {
    const db = fakeDb({ event: true })
    const a = await popupEvent(
      db,
      id,
      shop,
      { kind: 'view', visitor: 'a'.repeat(32) },
      '1.1.1.1',
      new Date('2026-12-07T10:00:00Z')
    )
    expect(a.status).toBe(202)
    expect(db.calls[0]!.args.dedupe).toBe(`view:${'a'.repeat(32)}:2026-12-07`)
    // The connection only as a day-salted hash (for the flood limit).
    expect(db.calls[0]!.args.ip_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(db.calls[0]!.args)).not.toContain('1.1.1.1')
    // An HMAC with a key from a server secret, not a plain hash.
    const day = new Date('2026-12-07T10:00:00Z')
    expect(db.calls[0]!.args.ip_hash).toBe(connection('1.1.1.1', day))
    expect(
      connection('1.1.1.1', day, visitorKey({ CRON_SECRET: 'a'.repeat(40) }))
    ).not.toBe(
      connection('1.1.1.1', day, visitorKey({ CRON_SECRET: 'b'.repeat(40) }))
    )
    expect(connection('1.1.1.1', day)).not.toBe(
      createHash('sha256').update('gros-popup:2026-12-07:1.1.1.1').digest('hex')
    )
    const bad = await popupEvent(db, id, shop, { kind: 'click', visitor: 'x' })
    expect(bad.status).toBe(400)
  })
})

describe('sign-ups', () => {
  beforeEach(() => vi.clearAllMocks())

  it('keeps a new sign-up, holds it truthfully and returns the code after signing up', async () => {
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: true, state: 'received' } }
    })
    const answer = await popupSignup(
      db,
      id,
      shop,
      '203.0.113.9',
      form(),
      fakeSubscriber,
      new Date('2026-12-07T10:00:00Z')
    )
    expect(answer.status).toBe(200)
    expect(answer.body).toEqual({
      ok: true,
      state: 'received',
      code: 'WELCOME10',
      doubleOptIn: false
    })
    const record = db.calls.find((c) => c.fn === 'record_popup_signup')!.args
    expect(record.email).toBe('ana@example.com')
    expect(record.email_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(record.ip_hash).toMatch(/^[a-f0-9]{64}$/)
    expect(JSON.stringify(record)).not.toContain('203.0.113.9')
    const finish = db.calls.find((c) => c.fn === 'finish_popup_signup')!.args
    expect(finish).toMatchObject({ signup: 's1', state: 'held' })
  })

  it('never says "check your inbox" unless Klaviyo accepted a double opt-in request', async () => {
    const accepted = {
      subscribe: async () => ({ state: 'requested' as const, detail: 'ok' })
    }
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: true, state: 'received' } }
    })
    const yes = await popupSignup(db, id, shop, '1.1.1.1', form(), accepted)
    expect(yes.body).toMatchObject({ state: 'requested', doubleOptIn: true })
    const single = fakeDb({
      config: live({ list: { id: 'L', name: 'N', optIn: 'single' } }),
      signup: { data: { id: 's1', new: true, state: 'received' } }
    })
    const no = await popupSignup(single, id, shop, '1.1.1.1', form(), accepted)
    expect(no.body).toMatchObject({ state: 'requested', doubleOptIn: false })
  })

  it.each([true, false])(
    'withholds a hidden code from new=%s sign-up responses while keeping truthful opt-in status',
    async (isNew) => {
      const subscribe = vi.fn(async () => ({
        state: 'requested' as const,
        detail: 'ok'
      }))
      const db = fakeDb({
        config: live({ success: { showCode: false } }),
        signup: { data: { id: 's1', new: isNew, state: 'requested' } }
      })
      const answer = await popupSignup(db, id, shop, '1.1.1.1', form(), {
        subscribe
      })
      expect(answer.status).toBe(200)
      expect(answer.body).toEqual({
        ok: true,
        state: isNew ? 'requested' : 'duplicate',
        code: null,
        doubleOptIn: isNew
      })
      expect(JSON.stringify(answer.body)).not.toContain('WELCOME10')
      expect(subscribe).toHaveBeenCalledTimes(isNew ? 1 : 0)
    }
  )

  it('reports a repeat sign-up as already signed up, without sending it again', async () => {
    const subscribe = vi.fn()
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: false, state: 'held' } }
    })
    const answer = await popupSignup(db, id, shop, '1.1.1.1', form(), {
      subscribe
    })
    expect(answer.body).toMatchObject({ ok: true, state: 'duplicate' })
    expect(subscribe).not.toHaveBeenCalled()
  })

  it('keeps the sign-up even when the subscriber fails, and records the failure', async () => {
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: true, state: 'received' } }
    })
    const answer = await popupSignup(db, id, shop, '1.1.1.1', form(), {
      subscribe: () => Promise.reject(new Error('down'))
    })
    expect(answer.status).toBe(200)
    expect(
      db.calls.find((c) => c.fn === 'finish_popup_signup')!.args.state
    ).toBe('failed')
  })

  it.each([
    [form({ email: 'nope' }), 400, /email address/],
    [form({ phone: '+15555550123', smsConsent: false }), 400, /Tick the box/],
    [form({ phone: '555', smsConsent: true }), 400, /country code/],
    [{ email: 'a@b.co' }, 400, /form/]
  ])('refuses a bad form (%#)', async (body, status, message) => {
    const db = fakeDb({ config: live() })
    const answer = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      body,
      fakeSubscriber
    )
    expect(answer.status).toBe(status)
    expect(JSON.stringify(answer.body)).toMatch(message)
    expect(db.calls.some((c) => c.fn === 'record_popup_signup')).toBe(false)
  })

  it('refuses text sign-ups when SMS is off, and other websites', async () => {
    const db = fakeDb({ config: live() })
    const sms = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ phone: '+15555550123', smsConsent: true }),
      fakeSubscriber
    )
    expect(sms.status).toBe(400)
    const other = await popupSignup(
      db,
      id,
      'https://evil.example.com',
      '1.1.1.1',
      form(),
      fakeSubscriber
    )
    expect(other.status).toBe(404)
  })

  it('tells the visitor plainly when to try again', async () => {
    const limited = fakeDb({
      config: live(),
      signup: { error: { code: 'PT429' } }
    })
    expect(
      (await popupSignup(limited, id, shop, '1.1.1.1', form(), fakeSubscriber))
        .status
    ).toBe(429)
    const gone = fakeDb({ config: null })
    expect(
      (await popupSignup(gone, id, shop, '1.1.1.1', form(), fakeSubscriber))
        .status
    ).toBe(404)
    const down = fakeDb({
      config: live(),
      signup: { error: { code: 'XX000' } }
    })
    const answer = await popupSignup(
      down,
      id,
      shop,
      '1.1.1.1',
      form(),
      fakeSubscriber
    )
    expect(answer.status).toBe(503)
    expect(JSON.stringify(answer.body)).toMatch(/try again/)
  })
})

describe('subscriber adapters', () => {
  it('never claim a Klaviyo subscription while the write lock is on', async () => {
    const signup = {
      email: 'a@b.co',
      phone: null,
      smsConsent: false,
      listId: 'L',
      tenantId: 't',
      answers: []
    }
    expect((await fakeSubscriber.subscribe(signup)).state).toBe('held')
    // The lock is on by default; the real adapter holds without touching the db.
    const db = {
      from: () => {
        throw new Error('must not read the connection while locked')
      },
      rpc: () => {
        throw new Error('must not read the key while locked')
      }
    } as unknown as Parameters<typeof klaviyoSubscriber>[0]
    expect((await klaviyoSubscriber(db).subscribe(signup)).state).toBe('held')
  })
})

describe('first-party answers', () => {
  const questions = [
    { text: 'Who are you shopping for today?', options: ['Myself', 'A gift'] },
    { text: 'How did you find us?', options: ['Search', 'A friend'] }
  ]

  it('keeps only answers to the popup’s own questions, with one of their options, once each', () => {
    expect(
      keptAnswers(questions, [
        { question: 'How did you find us?', answer: 'A friend' },
        { question: 'How did you find us?', answer: 'Search' },
        { question: 'Who are you shopping for today?', answer: 'Everyone' },
        { question: 'What is your salary?', answer: 'A lot' }
      ])
    ).toEqual([{ question: 'How did you find us?', answer: 'A friend' }])
    expect(keptAnswers(undefined, [{ question: 'x', answer: 'y' }])).toEqual([])
  })

  it('stores the kept answers with the sign-up and hands them to the subscriber', async () => {
    const subscribe = vi.fn(async () => ({
      state: 'requested' as const,
      detail: 'ok'
    }))
    const db = fakeDb({
      config: live({ questions }),
      signup: { data: { id: 's1', new: true, state: 'received' } }
    })
    const answer = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({
        answers: [
          { question: 'Who are you shopping for today?', answer: 'A gift' },
          { question: 'Made up', answer: 'Nope' }
        ]
      }),
      { subscribe }
    )
    expect(answer.status).toBe(200)
    const kept = [
      { question: 'Who are you shopping for today?', answer: 'A gift' }
    ]
    expect(
      db.calls.find((c) => c.fn === 'record_popup_signup')!.args.answers
    ).toEqual(kept)
    expect(subscribe).toHaveBeenCalledWith(
      expect.objectContaining({ answers: kept })
    )
  })

  it('refuses malformed answers before touching the database', async () => {
    const db = fakeDb({ config: live({ questions }) })
    const answer = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ answers: [{ question: 'x'.repeat(81), answer: 'y' }] }),
      fakeSubscriber
    )
    expect(answer.status).toBe(400)
    expect(db.calls.map((c) => c.fn)).not.toContain('record_popup_signup')
  })
})

describe('a store’s config, one line per store (POP-AUTO-102)', () => {
  const store = 'gs_0123456789abcdef0123456789abcdef'
  const storeDb = (data: unknown, error: { code: string } | null = null) => {
    const calls: Call[] = []
    return {
      calls,
      rpc(fn: string, args: Record<string, unknown>) {
        calls.push({ fn, args })
        return Promise.resolve({ data, error })
      }
    }
  }
  it('answers with the live popup’s own id, document and rules, never the code or list', async () => {
    const db = storeDb({ publicId: id, revision: 4, payload: payload() })
    const answer = await popupStoreConfig(db, store, shop)
    expect(db.calls).toEqual([
      { fn: 'popup_store_config', args: { store_id: store, origin: shop } }
    ])
    expect(answer.status).toBe(200)
    expect(answer.origin).toBe(shop)
    const body = answer.body as Record<string, unknown>
    expect(body.popup).toBe(id)
    expect(body.revision).toBe(4)
    expect(JSON.stringify(body)).not.toMatch(/WELCOME10|LIST1/)
  })
  it('answers nothing for a wrong id, no website, another website or no live popup', async () => {
    const db = storeDb({ publicId: id, revision: 4, payload: payload() })
    expect((await popupStoreConfig(db, 'gs_bad', shop)).status).toBe(404)
    expect((await popupStoreConfig(db, store, null)).status).toBe(404)
    expect(db.calls).toHaveLength(0)
    expect(
      (await popupStoreConfig(db, store, 'https://other.example.com')).status
    ).toBe(404)
    expect((await popupStoreConfig(storeDb(null), store, shop)).status).toBe(
      404
    )
    expect(
      (
        await popupStoreConfig(
          storeDb({ publicId: 'not-a-popup', revision: 1, payload: payload() }),
          store,
          shop
        )
      ).status
    ).toBe(404)
  })
  it('says unavailable when the database fails', async () => {
    expect(
      (await popupStoreConfig(storeDb(null, { code: 'XX000' }), store, shop))
        .status
    ).toBe(503)
  })
})

describe('a running test on the storefront (POP-AUTO-103)', () => {
  const testId = '00000000-0000-4000-8000-0000000000aa'
  const challenger = {
    markup: '<div class="gros-root">B</div>',
    styles: '.gros-root{color:blue}',
    display: { delaySeconds: 20 },
    teaserLabel: 'Open B'
  }
  it('gives arm b’s document, rules and teaser, and nothing else of the test', async () => {
    const db = fakeDb({
      config: { ...live(), test: { id: testId, challenger } }
    })
    const answer = await popupConfig(db, id, shop)
    const body = answer.body as {
      test: {
        id: string
        b: { document: string; display: unknown; teaser: { label: string } }
      }
    }
    expect(body.test.id).toBe(testId)
    expect(body.test.b.document).toContain('color:blue')
    expect(body.test.b.display).toEqual({ delaySeconds: 20 })
    expect(body.test.b.teaser.label).toBe('Open B')
    expect(JSON.stringify(body.test)).not.toMatch(/WELCOME10|LIST1|change/)
  })
  it('gives no test without one, or with a malformed one', async () => {
    expect(
      (
        (await popupConfig(fakeDb({ config: live() }), id, shop)).body as {
          test: unknown
        }
      ).test
    ).toBeNull()
    expect(
      (
        (
          await popupConfig(
            fakeDb({ config: { ...live(), test: { id: 'x', challenger } } }),
            id,
            shop
          )
        ).body as { test: unknown }
      ).test
    ).toBeNull()
  })
  it('counts a visitor once in a test arm when they may see it, apart from views', async () => {
    const db = fakeDb({})
    const visitor = 'a'.repeat(32)
    await popupEvent(
      db,
      id,
      shop,
      { kind: 'exposure', visitor, test: testId, arm: 'b' },
      '1.1.1.1',
      new Date('2026-12-15T10:00:00Z')
    )
    expect(db.calls).toEqual([
      {
        fn: 'record_popup_test_event',
        args: {
          public_id: id,
          test: testId,
          arm: 'b',
          kind: 'exposure',
          visitor,
          origin: shop,
          ip_hash: expect.stringMatching(/^[a-f0-9]{64}$/)
        }
      }
    ])
    // A view is only a view now, whatever arm it names.
    const plain = fakeDb({})
    await popupEvent(plain, id, shop, {
      kind: 'view',
      visitor,
      test: testId,
      arm: 'b'
    })
    expect(plain.calls.map((c) => c.fn)).toEqual(['record_popup_event'])
    for (const bad of [
      { kind: 'exposure', visitor, arm: 'b' },
      { kind: 'exposure', visitor, test: testId, arm: 'c' },
      { kind: 'exposure', visitor: 'x', test: testId, arm: 'a' }
    ])
      expect((await popupEvent(fakeDb({}), id, shop, bad)).status).toBe(400)
  })
})

describe('a sign-up in a test arm (POP-AUTO-103)', () => {
  const testId = '00000000-0000-4000-8000-0000000000aa'
  it('counts a new sign-up once in its arm, tied to the sign-up, never a repeated one', async () => {
    const visitor = 'b'.repeat(32)
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: true, state: 'received' } }
    })
    await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ test: testId, arm: 'b', visitor }),
      fakeSubscriber
    )
    expect(db.calls.at(-1)).toEqual({
      fn: 'record_popup_test_event',
      args: {
        public_id: id,
        test: testId,
        arm: 'b',
        kind: 'signup',
        visitor,
        origin: shop,
        ip_hash: expect.stringMatching(/^[a-f0-9]{64}$/),
        signup: 's1'
      }
    })
    const again = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: false, state: 'received' } }
    })
    await popupSignup(
      again,
      id,
      shop,
      '1.1.1.1',
      form({ test: testId, arm: 'b', visitor }),
      fakeSubscriber
    )
    expect(again.calls.some((c) => c.fn === 'record_popup_test_event')).toBe(
      false
    )
    // Without the visitor id it cannot be tied to an exposure: not counted.
    const anonymous = fakeDb({
      config: live(),
      signup: { data: { id: 's2', new: true, state: 'received' } }
    })
    await popupSignup(
      anonymous,
      id,
      shop,
      '1.1.1.1',
      form({ test: testId, arm: 'b' }),
      fakeSubscriber
    )
    expect(
      anonymous.calls.some((c) => c.fn === 'record_popup_test_event')
    ).toBe(false)
  })
})

/** POP-OFFER-TEST-001: visitors split between two offers. */
describe('a test of two offers', () => {
  const testId = '00000000-0000-4000-8000-0000000000aa'
  const second = { codeId: 'c2', code: 'SAVE15', percent: 15 }
  const signUp = (promise: Parameters<typeof fakeDb>[0]['promise']) => {
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: true, state: 'received' } },
      promise
    })
    const subscribe = vi.fn(fakeSubscriber.subscribe)
    return popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ test: testId, arm: 'b', visitor: 'b'.repeat(32) }),
      { ...fakeSubscriber, subscribe }
    ).then((answer) => ({ answer, db, subscribe }))
  }
  it('gives side b its own code, on screen and to Klaviyo for the welcome email', async () => {
    const { answer, subscribe } = await signUp({
      data: { reward: second, showCode: true }
    })
    expect(answer.body).toMatchObject({ ok: true, code: 'SAVE15' })
    expect(subscribe.mock.calls[0]![0].offer).toMatchObject({ code: 'SAVE15' })
  })
  it('leaves the code to the email when that side sends it', async () => {
    const { answer, subscribe } = await signUp({
      data: { reward: second, showCode: false }
    })
    expect(answer.body).toMatchObject({ ok: true, code: null })
    expect(subscribe.mock.calls[0]![0].offer).toMatchObject({ code: 'SAVE15' })
  })
  it('never answers with another offer when it cannot read which one was shown', async () => {
    const { answer, db } = await signUp({ error: { code: '57014' } })
    expect(answer.status).toBe(503)
    expect(db.calls.some((c) => c.fn === 'record_popup_signup')).toBe(false)
  })
  it('gives nothing when the second offer ended meanwhile', async () => {
    const { answer, db } = await signUp({ data: { gone: true } })
    expect(answer.status).toBe(409)
    expect(db.calls.some((c) => c.fn === 'record_popup_signup')).toBe(false)
  })
  it('gives an address from before the test the popup’s own offer, not a second one', async () => {
    const db = fakeDb({
      config: live(),
      signup: { data: { id: 's1', new: false, state: 'received' } },
      promise: { data: { reward: second, showCode: true } }
    })
    const answer = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ test: testId, arm: 'b' }),
      fakeSubscriber
    )
    expect(answer.body).toMatchObject({ code: 'WELCOME10' })
  })
  it('never holds up a sign-up in GROS’s own test', async () => {
    const db = fakeDb({
      config: { ...live(), test: { id: testId, challenger: {}, offer: false } },
      signup: { data: { id: 's1', new: true, state: 'received' } },
      promise: { error: { code: 'PGRST202' } }
    })
    const answer = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ test: testId, arm: 'b' }),
      fakeSubscriber
    )
    expect(answer.status).toBe(200)
  })
  it('tells the embed to leave out visitors who already saw an offer', async () => {
    const challenger = {
      markup: '<div class="gros-root">B</div>',
      styles: '',
      display: { delaySeconds: 5 },
      teaserLabel: 'Open B'
    }
    const config = (offer: boolean) =>
      popupConfig(
        fakeDb({
          config: { ...live(), test: { id: testId, challenger, offer } }
        }),
        id,
        shop
      ).then((a) => (a.body as { test: { fresh?: boolean } }).test)
    expect((await config(true)).fresh).toBe(true)
    expect((await config(false)).fresh).toBeFalsy()
  })
})

/** POP-OFFER-202: what other shoppers see and get instead. */
describe('offers for other shoppers', () => {
  const groups = {
    leaving: {
      markup: '<p>Free sample</p>',
      styles: 'p{}',
      reward: { offerId: 'o1', code: 'SAMPLE1', label: 'Free sample' },
      teaserLabel: 'Get a free sample'
    },
    big_cart: {
      markup: '<p>Free shipping</p>',
      styles: 'p{}',
      reward: { offerId: 'o2', code: null, label: 'Free shipping' },
      over: 80
    }
  }
  const reward = { codeId: 'c1', code: 'WELCOME10', label: '10% off' }

  it('tells the embed which groups there are, never what they get', async () => {
    const db = fakeDb({ config: live({ groups }) })
    const { body } = await popupConfig(db, id, shop)
    expect((body as Record<string, unknown>).groups).toEqual({
      leaving: {},
      big_cart: { over: 80 }
    })
    expect(JSON.stringify(body)).not.toContain('Free sample')
    const none = await popupConfig(fakeDb({ config: live() }), id, shop)
    expect((none.body as Record<string, unknown>).groups).toBeNull()
  })

  it('serves one group’s popup, without its code', async () => {
    const db = fakeDb({ config: live({ groups }) })
    const ask = (group: ReturnType<typeof groupParam>, origin = shop) =>
      popupConfig(db, id, origin, { group, arm: 'a' })
    const { body } = await ask(groupParam('leaving'))
    expect((body as { document: string }).document).toContain('Free sample')
    expect(JSON.stringify(body)).toContain('Get a free sample')
    expect(JSON.stringify(body)).not.toContain('SAMPLE1')
    expect((await ask('bought')).status).toBe(404)
    expect((await ask('leaving', 'https://evil.example.com')).status).toBe(404)
    expect(groupParam('vip')).toBeNull()
  })

  it('gives the sign-up the code of the popup it saw, and tells Klaviyo which', async () => {
    const signup = { data: { id: 's1', new: true, state: 'received' } }
    const subscriber = {
      subscribe: vi.fn(
        async () => ({ state: 'requested', detail: '' }) as const
      )
    }
    const send = (
      body: Record<string, unknown>,
      db = fakeDb({ config: live({ groups, reward }), signup })
    ) => popupSignup(db, id, shop, '1.1.1.1', form(body), subscriber)
    const seen = await send({ group: 'leaving' })
    expect(seen.body).toMatchObject({ code: 'SAMPLE1' })
    expect(subscriber.subscribe).toHaveBeenLastCalledWith(
      expect.objectContaining({
        offer: { group: 'leaving', label: 'Free sample', code: 'SAMPLE1' }
      })
    )
    expect((await send({})).body).toMatchObject({ code: 'WELCOME10' })
    // A group this popup does not have, or a made-up one, is a new visitor.
    for (const group of ['bought', 'vip'])
      expect((await send({ group })).body).toMatchObject({ code: 'WELCOME10' })
  })

  it('answers the same address with the offer it got first', async () => {
    const db = fakeDb({
      config: live({ groups, reward }),
      signup: { data: { id: 's1', new: false, state: 'requested' } }
    })
    const rpc = db.rpc.bind(db)
    db.rpc = (fn, args) =>
      fn === 'keep_popup_signup_offer'
        ? Promise.resolve({
            data: { group: 'new', label: '10% off', code: 'WELCOME10' },
            error: null
          })
        : rpc(fn, args)
    const answer = await popupSignup(
      db,
      id,
      shop,
      '1.1.1.1',
      form({ group: 'leaving' }),
      fakeSubscriber
    )
    expect(answer.body).toMatchObject({ code: 'WELCOME10' })
  })
})

/** POP-VISIT-301: the same popup and offer, in another visitor's words. */
describe('words for other visitors', () => {
  const versions = {
    returning: { markup: '<p>Still thinking?</p>', styles: 'p{}' },
    leaving: { markup: '<p>Before you go</p>', styles: 'p{}' }
  }
  const test = (challenger: object) => ({
    id: '00000000-0000-4000-8000-0000000000aa',
    challenger: {
      markup: '<p>B</p>',
      styles: 'p{}',
      display: {},
      ...challenger
    }
  })
  const config = (extra: object = {}, running?: object) => {
    const base = live({ versions, ...extra }) as Record<string, unknown>
    return fakeDb({
      config: (running ? { ...base, test: running } : base) as never
    })
  }
  const groupsOf = async (db: ReturnType<typeof fakeDb>) =>
    ((await popupConfig(db, id, shop)).body as { groups: unknown }).groups

  it('tells the embed only that the words differ, and serves each', async () => {
    expect(await groupsOf(config())).toEqual({
      returning: { words: true },
      leaving: { words: true }
    })
    const { body } = await popupConfig(config(), id, shop, {
      group: groupParam('returning'),
      arm: 'a'
    })
    expect((body as { document: string }).document).toContain('Still thinking?')
  })

  it('a group’s own offer wins over the words', async () => {
    const groups = {
      leaving: { markup: '<p>20% off</p>', styles: 'p{}', reward: null }
    }
    expect(await groupsOf(config({ groups }))).toEqual({
      returning: { words: true },
      leaving: {}
    })
  })

  it('a headline test shows everyone what is tested; others keep the words', async () => {
    expect(await groupsOf(config({}, test({})))).toBeNull()
    const photo = test({
      versions: { returning: { markup: '<p>Again, B</p>', styles: 'p{}' } }
    })
    const b = await popupConfig(config({}, photo), id, shop, {
      group: 'returning',
      arm: 'b'
    })
    expect((b.body as { document: string }).document).toContain('Again, B')
  })
})

describe('the phone page (POP-SPLIT-001)', () => {
  const sms = {
    sms: { enabled: true },
    smsConsentText: 'I agree to get texts.'
  }
  const withPhone = form({ phone: '+15551234567', smsConsent: true })
  const spy = (state: 'requested' | 'failed' = 'requested') => ({
    subscribe: vi.fn().mockResolvedValue({ state, detail: 'x' })
  })

  it.each([
    [true, { phoneOnly: true }],
    [false, {}]
  ])(
    'adds the number to the sign-up this visit made (email sent: %s)',
    async (wasSent, extra) => {
      const db = fakeDb({
        config: live(sms),
        signup: { data: { id: 's1', new: false, state: 'requested' } },
        phone: { data: { added: true, sent: wasSent } }
      })
      const to = spy()
      const res = await popupSignup(db, id, shop, '1.2.3.4', withPhone, to)
      expect(res).toMatchObject({ status: 200, body: { ok: true } })
      expect(
        db.calls.find((c) => c.fn === 'add_popup_signup_phone')!.args
      ).toEqual({
        public_id: id,
        submission: '00000000-0000-4000-8000-0000000051a1',
        email_hash: createHash('sha256')
          .update('ana@example.com', 'utf8')
          .digest('hex'),
        phone: '+15551234567',
        sms_consent_text: 'I agree to get texts.',
        origin: shop
      })
      const signup = to.subscribe.mock.calls[0]![0]
      expect(signup).toMatchObject({
        email: 'ana@example.com',
        phone: '+15551234567',
        smsConsent: true,
        ...extra
      })
      expect('phoneOnly' in signup).toBe(wasSent)
      expect(db.calls.at(-1)).toMatchObject({
        fn: 'finish_popup_signup',
        args: { signup: 's1', state: 'requested' }
      })
    }
  )

  it('sends nothing when the number does not belong to this visit', async () => {
    const db = fakeDb({
      config: live(sms),
      signup: { data: { id: 's1', new: false, state: 'requested' } },
      phone: { data: { added: false, sent: false } }
    })
    const to = spy()
    const res = await popupSignup(db, id, shop, '1.2.3.4', withPhone, to)
    expect(res.status).toBe(200)
    expect(to.subscribe).not.toHaveBeenCalled()
  })

  it('asks to try again when the number could not be saved', async () => {
    const db = fakeDb({
      config: live(sms),
      signup: { data: { id: 's1', new: false, state: 'requested' } },
      phone: { error: { code: 'XX000' } }
    })
    const res = await popupSignup(db, id, shop, '1.2.3.4', withPhone, spy())
    expect(res).toMatchObject({
      status: 503,
      body: { error: expect.stringContaining('your number') }
    })
  })
})
