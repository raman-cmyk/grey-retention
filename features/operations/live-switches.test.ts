// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { klaviyoSwitches, liveSwitches } from './live-switches'

const byLabel = (env: Record<string, string>) =>
  Object.fromEntries(liveSwitches(env).map((s) => [s.label, s]))

describe('the go-live switches (OPS-LIVE)', () => {
  it('says everything is off on a server with nothing set, and how to turn each on', () => {
    const s = byLabel({})
    expect(Object.keys(s)).toEqual([
      'Real AI',
      'AI team in “Create email”',
      'AI team in “Plan next 15 days”',
      'Design studio',
      'Copy the chosen design',
      'Your own emails',
      'Scratch from the library',
      'Klaviyo reading',
      'Klaviyo writing',
      'Klaviyo drafts',
      'Flows into Klaviyo',
      'Turning flows on',
      'Shopify reading',
      'Website reading',
      'Competitor inbox',
      'Buying credits',
      'Background jobs'
    ])
    for (const label of [
      'Real AI',
      'AI team in “Create email”',
      'AI team in “Plan next 15 days”',
      'Design studio',
      'Copy the chosen design',
      'Your own emails',
      'Scratch from the library',
      'Klaviyo reading',
      'Klaviyo drafts',
      'Flows into Klaviyo',
      'Turning flows on',
      'Shopify reading',
      'Website reading',
      'Competitor inbox',
      'Buying credits'
    ])
      expect(s[label]!.state, label).toBe('off')
    expect(s['Copy the chosen design']!.detail).toContain(
      'DESIGN_LIBRARY_COPY=on'
    )
    expect(s['Your own emails']!.detail).toContain('DESIGN_UPLOAD_COPY=on')
    expect(s['Scratch from the library']!.detail).toContain(
      'DESIGN_LIBRARY_SCRATCH=on'
    )
    expect(s['Real AI']!.detail).toContain('GEMINI_API_KEY')
    expect(s['Klaviyo reading']!.detail).toContain('KLAVIYO_MODE=live')
    expect(s['Shopify reading']!.detail).toContain('SHOPIFY_MODE=live')
    expect(s['Background jobs']!.detail).toContain('SCHEDULED_JOBS_ENABLED')
  })

  it('says whether stores can buy credits, never a key', () => {
    const buying = (key: string) =>
      byLabel({
        STRIPE_SECRET_KEY: key,
        STRIPE_WEBHOOK_SECRET: 'whsec_fixture'
      })['Buying credits']!
    const test = buying(`sk_${'test'}_${'a'.repeat(24)}`)
    expect(test.state).toBe('attention')
    expect(test.detail).toContain('test mode')
    expect(buying(`sk_${'live'}_${'a'.repeat(24)}`).state).toBe('on')
    expect(test.detail).not.toContain('a'.repeat(24))
  })

  it('says which ways of connecting Shopify are on', () => {
    const key = byLabel({ SHOPIFY_MODE: 'live' })['Shopify reading']!
    expect(key).toMatchObject({ state: 'on' })
    expect(key.detail).toContain('SHOPIFY_SIGN_IN=on')
    expect(
      byLabel({ SHOPIFY_MODE: 'live', SHOPIFY_SIGN_IN: 'on' })[
        'Shopify reading'
      ]!.detail
    ).toContain(
      'or by signing in. GROS reads it, and adds a discount code only when'
    )
    expect(byLabel({ SHOPIFY_SIGN_IN: 'on' })['Shopify reading']!.state).toBe(
      'off'
    )
  })

  it('says what is live, with the models in use, never a key', () => {
    const key = 'AIza-secret-value-123'
    const env = {
      GEMINI_API_KEY: key,
      EMAIL_BUILD_AGENTS: 'on',
      STRATEGY_AGENTS: 'on',
      DESIGN_STUDIO: 'on',
      DESIGN_LIBRARY_COPY: 'on',
      DESIGN_UPLOAD_COPY: 'on',
      DESIGN_LIBRARY_SCRATCH: 'on',
      KLAVIYO_MODE: 'live',
      KLAVIYO_DRAFT_PUSH: 'live',
      KLAVIYO_WRITE_LOCK: 'unlocked',
      SITE_READER_MODE: 'live'
    }
    const s = byLabel(env)
    for (const label of [
      'Real AI',
      'AI team in “Create email”',
      'AI team in “Plan next 15 days”',
      'Design studio',
      'Copy the chosen design',
      'Your own emails',
      'Scratch from the library',
      'Klaviyo reading',
      'Klaviyo drafts',
      'Website reading'
    ])
      expect(s[label]!.state, label).toBe('on')
    expect(s['Real AI']!.detail).toContain('gemini-3.5-flash-lite')
    expect(s['Real AI']!.detail).toContain('gemini-3.8-flash')
    expect(JSON.stringify(liveSwitches(env))).not.toContain(key)
  })

  it('flags a switch that is set but cannot work', () => {
    const s = byLabel({
      EMAIL_BUILD_AGENTS: 'on',
      STRATEGY_AGENTS: 'on',
      DESIGN_STUDIO: 'on',
      KLAVIYO_DRAFT_PUSH: 'live',
      INBOX_TRANSPORT: 'pop3'
    })
    for (const label of [
      'AI team in “Create email”',
      'AI team in “Plan next 15 days”',
      'Design studio',
      'Klaviyo drafts',
      'Competitor inbox'
    ])
      expect(s[label]!.state, label).toBe('attention')
    expect(
      byLabel({ GEMINI_API_KEY: 'k', GEMINI_COPY_MODEL: 'gemini-unpriced' })[
        'Real AI'
      ]!.state
    ).toBe('attention')
    // Real AI, but sample Klaviyo data: planning stays code only.
    const plan = byLabel({ GEMINI_API_KEY: 'k', STRATEGY_AGENTS: 'on' })[
      'AI team in “Plan next 15 days”'
    ]!
    expect(plan.state).toBe('attention')
    expect(plan.detail).toContain('KLAVIYO_MODE=live')
  })

  it('says drafts cannot be written while Klaviyo is locked (KLV-LOCK-001)', () => {
    for (const lock of [undefined, '', 'UNLOCKED', ' unlocked'])
      expect(
        byLabel({
          KLAVIYO_MODE: 'live',
          KLAVIYO_DRAFT_PUSH: 'live',
          ...(lock === undefined ? {} : { KLAVIYO_WRITE_LOCK: lock })
        })['Klaviyo drafts']
      ).toMatchObject({
        state: 'attention',
        detail: expect.stringContaining('locked')
      })
  })

  it('says for whom Klaviyo writing is open (FLOW-125)', () => {
    const says = (lock?: string) =>
      byLabel(lock === undefined ? {} : { KLAVIYO_WRITE_LOCK: lock })[
        'Klaviyo writing'
      ]
    for (const lock of [undefined, '', 'locked', 'off'])
      expect(says(lock)).toMatchObject({
        state: 'off',
        detail: expect.stringContaining('Locked for every store')
      })
    expect(says('unlocked')).toMatchObject({
      state: 'on',
      detail: expect.stringContaining('every connected store')
    })
    for (const lock of ['only:pk_ABCDE:WXYZ', 'only:pk_ABCDE••••••••WXYZ'])
      expect(says(lock)).toMatchObject({
        state: 'on',
        detail:
          'Open for the flows of one Klaviyo key only: pk_ABCDE…WXYZ. Everything else, and every other store, is locked.'
      })
    // A whole key by mistake: locked, and never shown again.
    const whole = `pk_${'a1'.repeat(17)}`
    for (const lock of [
      'only:',
      `only:${whole}`,
      whole,
      'only: pk_ABCDE:WXYZ',
      'Only:pk_ABCDE:WXYZ',
      'UNLOCKED'
    ]) {
      expect(says(lock)!.state).toBe('attention')
      expect(says(lock)!.detail).toContain('Locked for every store')
      expect(says(lock)!.detail).not.toContain(whole)
    }
    // Never a word about opening every store while one key is open.
    const drafts = byLabel({
      KLAVIYO_MODE: 'live',
      KLAVIYO_DRAFT_PUSH: 'live',
      KLAVIYO_WRITE_LOCK: 'only:pk_ABCDE:WXYZ'
    })['Klaviyo drafts']!
    expect(drafts.detail).toContain('stay locked for every store')
    expect(drafts.detail).not.toContain('unlocked')
  })

  it('says whether the flows GROS builds can go to Klaviyo (FLOW-126)', () => {
    const on = { JOURNEY_SAVE: 'on', JOURNEY_TURN_ON: 'on' }
    const labels = ['Flows into Klaviyo', 'Turning flows on']
    const states = (env: Record<string, string>) =>
      labels.map((l) => byLabel(env)[l]!.state)
    expect(byLabel({})[labels[0]!]!.detail).toContain('JOURNEY_SAVE=on')
    expect(byLabel({})[labels[1]!]!.detail).toContain('JOURNEY_TURN_ON=on')
    // On, but the lock still stops every click.
    expect(states(on)).toEqual(['attention', 'attention'])
    for (const lock of ['unlocked', 'only:pk_ABCDE:WXYZ'])
      expect(states({ ...on, KLAVIYO_WRITE_LOCK: lock })).toEqual(['on', 'on'])
    expect(
      states({ JOURNEY_SAVE: 'on', KLAVIYO_WRITE_LOCK: 'unlocked' })
    ).toEqual(['on', 'off'])
  })

  it('says when the fake AI is forced over a real key', () => {
    const s = byLabel({ GEMINI_API_KEY: 'k', AI_DEFAULT_PROVIDER: 'fake' })
    expect(s['Real AI']).toMatchObject({ state: 'off' })
    expect(s['Real AI']!.detail).toContain('AI_DEFAULT_PROVIDER=fake')
  })
})

describe('the Klaviyo switches (ADM-KLAVIYO)', () => {
  it('picks reading and drafts, whatever their state', () => {
    expect(klaviyoSwitches({}).map((s) => s.label)).toEqual([
      'Klaviyo reading',
      'Klaviyo writing',
      'Klaviyo drafts',
      'Flows into Klaviyo',
      'Turning flows on'
    ])
    expect(
      klaviyoSwitches({ KLAVIYO_MODE: 'live' }).map((s) => s.label)
    ).toEqual([
      'Klaviyo reading',
      'Klaviyo writing',
      'Klaviyo drafts',
      'Flows into Klaviyo',
      'Turning flows on'
    ])
  })
})
