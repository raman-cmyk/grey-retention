// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { setupInputSchema, setupMessages } from './setup-contract'
import { playbooks } from './playbooks'
const now = Date.parse('2026-12-15T00:00:00Z')
import { setupFixture as input } from '@/tests/fixtures/campaign-setup'
describe('campaign setup contract', () => {
  it('rejects unknown fields and unsupported channels', () => {
    expect(
      setupInputSchema.safeParse({ ...input, tenant: 'foreign' }).success
    ).toBe(false)
    expect(
      setupInputSchema.safeParse({ ...input, channel: 'push' }).success
    ).toBe(false)
    expect(
      setupInputSchema.safeParse({ ...input, productIds: ['one', 'one'] })
        .success
    ).toBe(false)
    expect(
      setupInputSchema.safeParse({ ...input, mode: 'steal', channel: 'sms' })
        .success
    ).toBe(false)
    expect(
      setupInputSchema.safeParse({
        ...input,
        mode: 'sequence',
        playbook: 'invented'
      }).success
    ).toBe(false)
  })
  it('uses the brand timezone and resolves DST explicitly', () => {
    expect(setupMessages(input, 'America/New_York', now)[0]!.instant).toBe(
      '2027-02-01T15:00:00.000Z'
    )
    expect(() =>
      setupMessages(
        { ...input, date: '2027-03-14', time: '02:30' },
        'America/New_York',
        now
      )
    ).toThrow('does not exist')
    const fold = { ...input, date: '2027-11-07', time: '01:30' }
    expect(() => setupMessages(fold, 'America/New_York', now)).toThrow(
      'occurs twice'
    )
    expect(
      setupMessages(
        { ...fold, occurrence: 'later' },
        'America/New_York',
        now
      )[0]!.instant
    ).toBe('2027-11-07T06:30:00.000Z')
  })
  it('requires explicit skips for past messages and preserves SMS as planned', () => {
    expect(() =>
      setupMessages({ ...input, date: '2026-12-14' }, 'UTC', now)
    ).toThrow('past')
    expect(
      setupMessages(
        { ...input, date: '2026-12-14', skipped: [0] },
        'UTC',
        now
      )[0]
    ).toMatchObject({ skipped: true, instant: '' })
    expect(
      setupMessages({ ...input, channel: 'sms' }, 'UTC', now)[0]!.reason
    ).toContain('consent')
  })
  it('refuses stale skip and design indexes instead of guessing', () => {
    expect(() => setupMessages({ ...input, skipped: [2] }, 'UTC', now)).toThrow(
      'skipped message'
    )
    expect(() =>
      setupMessages(
        {
          ...input,
          channel: 'email_text',
          references: { '0': '00000000-0000-4000-8000-000000000001' }
        },
        'UTC',
        now
      )
    ).toThrow('designed emails')
  })
  it.each(playbooks.map((p) => [p.id] as const))(
    'reconstructs every intensity of %s from the server library',
    (id) => {
      for (const intensity of ['light', 'balanced', 'aggressive'] as const) {
        const messages = setupMessages(
          { ...input, mode: 'sequence', playbook: id, intensity },
          'UTC',
          now
        )
        expect(messages.length).toBeGreaterThan(0)
        expect(messages.length).toBeLessThanOrEqual(16)
        expect(new Set(messages.map((m) => m.index)).size).toBe(messages.length)
      }
    }
  )
})
