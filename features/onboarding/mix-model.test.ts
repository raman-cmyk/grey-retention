import { describe, expect, it } from 'vitest'
import { moved, picked, type Mix, type MixKey } from './mix-model'
import { copyStyles, pickedVoice } from '@/features/copy-styles/styles'

const mix = (
  offer: number,
  product: number,
  education: number,
  story: number
) => ({ offer, product, education, story }) satisfies Mix
const total = (m: Mix) => m.offer + m.product + m.education + m.story

describe('the ten emails (Growth)', () => {
  it('shares them evenly when a kind is picked or dropped, offers capped', () => {
    expect(picked(mix(0, 5, 0, 5), 'education', 4)).toEqual(mix(0, 4, 3, 3))
    expect(picked(mix(0, 10, 0, 0), 'offer', 4)).toEqual(mix(4, 6, 0, 0))
    expect(picked(mix(4, 6, 0, 0), 'offer', 4)).toEqual(mix(0, 10, 0, 0))
  })
  it('never leaves none, or only offers', () => {
    expect(picked(mix(0, 10, 0, 0), 'product', 4)).toBeNull()
    expect(picked(mix(4, 6, 0, 0), 'product', 4)).toBeNull()
  })
  it('moves one email at a time, each picked kind keeping one', () => {
    expect(moved(mix(0, 5, 0, 5), 'product', 1, 4)).toEqual(mix(0, 6, 0, 4))
    expect(moved(mix(0, 9, 0, 1), 'product', 1, 4)).toBeNull()
    expect(moved(mix(0, 9, 0, 1), 'story', -1, 4)).toBeNull()
    expect(moved(mix(0, 10, 0, 0), 'product', -1, 4)).toBeNull()
  })
  it('never passes the cap on offers, from either side', () => {
    expect(moved(mix(4, 6, 0, 0), 'offer', 1, 4)).toBeNull()
    expect(moved(mix(4, 6, 0, 0), 'product', -1, 4)).toBeNull()
    expect(moved(mix(3, 7, 0, 0), 'product', -1, 4)).toEqual(mix(4, 6, 0, 0))
  })
  it('is always ten', () => {
    const keys: MixKey[] = ['offer', 'product', 'education', 'story']
    const seen = new Set<string>()
    const walk = (m: Mix) => {
      const id = JSON.stringify(m)
      if (seen.has(id)) return
      seen.add(id)
      expect(total(m)).toBe(10)
      expect(m.offer).toBeLessThanOrEqual(4)
      for (const k of keys)
        for (const next of [
          picked(m, k, 4),
          moved(m, k, 1, 4),
          moved(m, k, -1, 4)
        ])
          if (next) walk(next)
    }
    walk(mix(0, 5, 0, 5))
    expect(seen.size).toBeGreaterThan(20)
  })
})

describe('the voice he picked (Words)', () => {
  it('knows its own lines, his words and none', () => {
    for (const v of copyStyles) expect(pickedVoice(` ${v.voice} `)).toBe(v.key)
    expect(pickedVoice('Calm, like a quiet Sunday')).toBe('own')
    expect(pickedVoice('  ')).toBeNull()
  })
})
