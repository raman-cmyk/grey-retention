import { describe, expect, it } from 'vitest'
import { auditWords } from './words'

describe('the admin log in words (ADM-CONSOLE)', () => {
  it('names admin team roles and store roles apart', () => {
    expect(auditWords('admin_invited', 'a@b.test', { role: 'admin' })).toBe(
      'Invited a@b.test to the admin team as Admin'
    )
    expect(auditWords('member_invited', 'a@b.test', { role: 'admin' })).toBe(
      'Invited a@b.test as Manager'
    )
    expect(
      auditWords('admin_changed', 'a@b.test', {
        fromActive: true,
        toActive: true,
        toRole: 'super_admin'
      })
    ).toBe('Made a@b.test Super admin')
  })

  it('says switching off and back on', () => {
    expect(
      auditWords('member_changed', 'a@b.test', {
        toStatus: 'inactive',
        toRole: 'staff'
      })
    ).toBe('Switched a@b.test off this store')
    expect(auditWords('admin_changed', 'a@b.test', { toActive: false })).toBe(
      'Switched a@b.test off the admin team'
    )
  })

  it('tells a created store with its owner from one with an invited owner', () => {
    expect(
      auditWords('store_created', 'Shop', {
        owner: 'o@s.test',
        ownerAdded: true
      })
    ).toBe('Created the store Shop with o@s.test as owner')
    expect(
      auditWords('store_created', 'Shop', {
        owner: 'o@s.test',
        ownerAdded: false
      })
    ).toBe('Created the store Shop and invited o@s.test as owner')
  })

  it('says how the AI cap changed, in dollars', () => {
    expect(
      auditWords('ai_cap_changed', 'platform daily AI cap', {
        fromMicro: 500_000,
        toMicro: 750_000
      })
    ).toBe('Changed GROS’s own daily AI cap from $0.50 to $0.75')
  })

  it('says plan and billing changes plainly (ADM-PLANS)', () => {
    expect(auditWords('plan_created', 'Growth', {})).toBe(
      'Created the plan Growth'
    )
    expect(
      auditWords('plan_changed', 'Old', { active: false, wasActive: true })
    ).toBe('Retired the plan Old')
    expect(auditWords('plan_changed', 'Growth', { active: true })).toBe(
      'Changed the plan Growth'
    )
    expect(
      auditWords('store_plan_set', 'Shop', {
        plan: 'Growth',
        fromPlan: 'Starter',
        billing: 'trial',
        trialDays: 14
      })
    ).toBe('Put Shop on Growth (was Starter), trial for 14 days')
    expect(
      auditWords('billing_set', 'Shop', {
        billing: 'past_due',
        note: 'Card failed'
      })
    ).toBe('Set Shop’s billing to past due: Card failed')
  })

  it('says block library changes plainly (ADM-TEMPLATES)', () => {
    expect(
      auditWords('block_retired', 'Hero block', {
        kind: 'hero',
        reason: 'Too busy'
      })
    ).toBe('Retired a hero block for every store: Too busy')
    expect(auditWords('block_restored', 'Hero block', { kind: 'hero' })).toBe(
      'Put a hero block back in use'
    )
    expect(
      auditWords('block_fixed', 'Hero block', {
        kind: 'hero',
        fromFamily: 'hero_image',
        family: 'hero_product'
      })
    ).toBe('Relabelled a hero block as hero product (was hero image)')
  })

  it('falls back to the action name for an action it does not know', () => {
    expect(auditWords('widget_moved', 'Shop', {})).toBe('widget moved: Shop')
  })
})
