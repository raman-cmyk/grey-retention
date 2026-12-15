import { describe, expect, it } from 'vitest'
import {
  autoName,
  bestCode,
  bestFor,
  mainList,
  popupKind,
  recommendedStyle
} from './autosetup'
import type { PopupList } from './content'

const now = new Date('2026-12-15T10:00:00Z')
const code = (
  id: string,
  percent: number,
  expiresAt: string | null = null
) => ({ id, code: `CODE${id}`, percent, expiresAt })
const list = (id: string, name: string): PopupList => ({
  id,
  name,
  optIn: 'single'
})

describe('the best approved code (POP-AUTO-101)', () => {
  it('offers the biggest discount the owner allows', () => {
    expect(
      bestCode([code('A', 10), code('B', 20), code('C', 15)], now)?.id
    ).toBe('B')
  })
  it('prefers a code that does not run out in the next two weeks', () => {
    expect(
      bestCode(
        [code('SOON', 20, '2026-12-20T00:00:00Z'), code('LONG', 15)],
        now
      )?.id
    ).toBe('LONG')
    // With nothing else, a code ending soon is still used.
    expect(bestCode([code('SOON', 20, '2026-12-20T00:00:00Z')], now)?.id).toBe(
      'SOON'
    )
  })
  it('never offers an expired code, and breaks ties by the longest life then the name', () => {
    expect(bestCode([code('OLD', 30, '2026-12-01T00:00:00Z')], now)).toBeNull()
    expect(
      bestCode(
        [
          code('B', 20, '2027-03-01T00:00:00Z'),
          code('A', 20, '2027-06-01T00:00:00Z')
        ],
        now
      )?.id
    ).toBe('A')
    expect(bestCode([code('B', 20), code('A', 20)], now)?.code).toBe('CODEA')
    expect(bestCode([], now)).toBeNull()
  })
})

describe('the main sign-up list, by one clear rule', () => {
  it('picks a list called Newsletter first', () => {
    expect(
      mainList([
        list('1', 'Email subscribers'),
        list('2', 'Monthly newsletter'),
        list('3', 'Newsletter')
      ])?.id
    ).toBe('3')
  })
  it('then any newsletter list, then a sign-up or subscriber list', () => {
    expect(
      mainList([list('1', 'Subscribers'), list('2', 'Monthly newsletter')])?.id
    ).toBe('2')
    expect(mainList([list('1', 'Pop-up signups')])?.id).toBe('1')
    expect(mainList([list('1', 'Email list')])?.id).toBe('1')
    expect(mainList([list('1', 'Master list')])?.id).toBe('1')
  })
  it('never picks VIP, wholesale, test, staff or suppression lists', () => {
    expect(
      mainList([
        list('1', 'VIP newsletter'),
        list('2', 'Wholesale sign-ups'),
        list('3', 'Test subscribers'),
        list('4', 'Staff newsletter'),
        list('5', 'Suppressed emails')
      ])
    ).toBeNull()
  })
  it('matches whole words only (no "Latest", "Contest", "Steam" or "Express" false hits)', () => {
    expect(mainList([list('1', 'Latest newsletter')])?.id).toBe('1')
    expect(mainList([list('1', 'Contest subscribers')])?.id).toBe('1')
    expect(mainList([list('1', 'Steam sign-ups')])?.id).toBe('1')
    expect(mainList([list('1', 'Express newsletter')])?.id).toBe('1')
    expect(mainList([list('1', 'Subscription box customers')])).toBeNull()
    expect(mainList([list('1', 'Mastermind attendees')])).toBeNull()
    expect(
      mainList([list('1', 'Press list'), list('2', 'Team newsletter')])
    ).toBeNull()
  })
  it('finds nothing when no list matches, so GROS makes one at go-live', () => {
    expect(mainList([list('1', 'Customers 2024')])).toBeNull()
    expect(mainList([])).toBeNull()
  })
})

describe('what a style is and is best for', () => {
  it('reads the kind from the game, the category or the tags', () => {
    expect(popupKind({ category: 'Game', tags: [] })).toBe('Card game')
    expect(
      popupKind({ category: 'Signup', tags: [] }, {
        interaction: { kind: 'reveal', cards: 9, picks: 3 }
      } as never)
    ).toBe('Card game')
    expect(popupKind({ category: 'Questions', tags: [] })).toBe('Questions')
    expect(popupKind({ category: 'Signup', tags: ['Quiz'] })).toBe('Questions')
    expect(popupKind({ category: 'Signup', tags: [] })).toBe('Sign-up')
  })
  it('says in one line what each kind is best for', () => {
    expect(bestFor['Card game']).toBe(
      'Card game — most sign-ups for discount offers'
    )
    expect(bestFor.Questions).toBe(
      'Ask first — learn what visitors want, then reward them'
    )
  })
  it('recommends the game with a discount, questions without one', () => {
    const styles = [
      { id: 'plain', kind: 'Sign-up' as const },
      { id: 'ask', kind: 'Questions' as const },
      { id: 'cards', kind: 'Card game' as const }
    ]
    expect(recommendedStyle(styles, true)).toBe('cards')
    expect(recommendedStyle(styles, false)).toBe('ask')
    expect(recommendedStyle([styles[0]!], true)).toBe('plain')
    expect(recommendedStyle([], true)).toBeNull()
  })
})

describe('the popup’s name', () => {
  it('is "<Brand> · <kind> · <Mon YYYY>" in the store’s time zone', () => {
    expect(autoName('Sample Store', 'Card game', now, 'UTC')).toBe(
      'Sample Store · Card game · Dec 2026'
    )
    expect(
      autoName(
        'Sample Store',
        'Questions',
        new Date('2026-12-31T20:00:00Z'),
        'Asia/Kathmandu'
      )
    ).toBe('Sample Store · Questions · Jan 2027')
  })
  it('keeps within 80 characters and never leaves the brand blank', () => {
    const long = autoName('x'.repeat(120), 'Sign-up', now, 'UTC')
    expect(long.length).toBeLessThanOrEqual(80)
    expect(long.endsWith(' · Sign-up · Dec 2026')).toBe(true)
    expect(autoName('  ', 'Sign-up', now, 'Not/AZone')).toBe(
      'My store · Sign-up · Dec 2026'
    )
  })
})
