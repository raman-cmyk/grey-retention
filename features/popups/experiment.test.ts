import { describe, expect, it } from 'vitest'
import {
  decide,
  liftSinceLaunch,
  liftWords,
  nextAreas,
  normalCdf,
  probabilityBetter,
  splitZ,
  srmZ,
  testingWords
} from './experiment'

const day = 86_400_000
const start = new Date('2026-12-01T00:00:00Z')
const after = (days: number) => new Date(start.getTime() + days * day)

describe('the test statistics (POP-AUTO-103)', () => {
  it('computes the normal distribution and the probability that b is better', () => {
    expect(normalCdf(0)).toBeCloseTo(0.5, 6)
    expect(normalCdf(1.96)).toBeCloseTo(0.975, 3)
    expect(normalCdf(-1.96)).toBeCloseTo(0.025, 3)
    expect(
      probabilityBetter(
        { views: 600, signups: 30 },
        { views: 600, signups: 30 }
      )
    ).toBeCloseTo(0.5, 6)
    expect(
      probabilityBetter(
        { views: 600, signups: 30 },
        { views: 600, signups: 55 }
      )
    ).toBeGreaterThan(0.99)
    expect(
      probabilityBetter(
        { views: 600, signups: 55 },
        { views: 600, signups: 30 }
      )
    ).toBeLessThan(0.01)
  })

  it('keeps going before 500 views per arm and 7 days, and says how far it is', () => {
    const early = decide(
      { viewsA: 250, signupsA: 10, viewsB: 250, signupsB: 25 },
      start,
      after(3)
    )
    expect(early).toMatchObject({ action: 'continue' })
    expect(early.action === 'continue' && early.progress).toBeCloseTo(3 / 7)
    expect(
      decide(
        { viewsA: 2000, signupsA: 60, viewsB: 2000, signupsB: 120 },
        start,
        after(6)
      ).action
    ).toBe('continue')
  })

  it('promotes a challenger that is better with 95% probability after 500 views and 7 days', () => {
    const d = decide(
      { viewsA: 600, signupsA: 30, viewsB: 600, signupsB: 55 },
      start,
      after(7)
    )
    expect(d).toMatchObject({ action: 'promote' })
    expect(d.action === 'promote' && d.lift).toBeCloseTo(55 / 30 - 1)
  })

  it('keeps the live version when it is better, or when four weeks show no clear difference', () => {
    expect(
      decide(
        { viewsA: 600, signupsA: 40, viewsB: 600, signupsB: 24 },
        start,
        after(8)
      ).action
    ).toBe('keep')
    expect(
      decide(
        { viewsA: 900, signupsA: 40, viewsB: 900, signupsB: 41 },
        start,
        after(28)
      )
    ).toMatchObject({
      action: 'keep',
      reason: expect.stringMatching(/four weeks/)
    })
  })

  it('stops a clearly worse challenger early (the guardrail), from 200 views per arm', () => {
    const worse = { viewsA: 220, signupsA: 30, viewsB: 220, signupsB: 5 }
    expect(decide(worse, start, after(1)).action).toBe('stop')
    expect(
      decide({ ...worse, viewsA: 150, viewsB: 150 }, start, after(1)).action
    ).toBe('continue')
  })
})

describe('the test order and what the owner reads', () => {
  it('goes headline → photo → button → timing → teaser, then round again', () => {
    expect(nextAreas(null)).toEqual([
      'headline',
      'photo',
      'button',
      'timing',
      'teaser'
    ])
    expect(nextAreas('photo')[0]).toBe('button')
    expect(nextAreas('teaser')[0]).toBe('headline')
  })
  it('compounds the wins since launch', () => {
    expect(liftSinceLaunch([0.1, 0.2])).toBeCloseTo(0.32)
    expect(liftWords([0.1, 0.2])).toBe('+32% since launch')
    expect(liftWords([])).toBeNull()
    expect(liftWords([-0.1])).toBeNull()
  })
  it('says what is being tested and how far it is', () => {
    expect(
      testingWords(
        {
          area: 'headline',
          startedAt: start.toISOString(),
          viewsA: 200,
          viewsB: 220
        },
        after(7)
      )
    ).toBe('Testing now: Headline, 40% done')
  })

  it('stops a test whose visitors were not split evenly (the counting went wrong)', () => {
    const started = new Date('2026-12-01T00:00:00Z')
    const now = new Date('2026-12-15T00:00:00Z')
    const d = decide(
      { viewsA: 700, signupsA: 35, viewsB: 400, signupsB: 40 },
      started,
      now
    )
    expect(d).toMatchObject({ action: 'stop' })
    expect(d.action === 'stop' && d.reason).toMatch(/not split evenly/)
    // A normal wobble is fine.
    expect(splitZ(520, 480)).toBeLessThan(srmZ)
    expect(
      decide(
        { viewsA: 520, signupsA: 26, viewsB: 480, signupsB: 24 },
        started,
        now
      ).action
    ).not.toBe('stop')
  })
})
