import { describe, expect, it } from 'vitest'
import { mainList } from './autosetup'

const list = (name: string) => ({ id: name, name, optIn: 'single' as const })

describe('mainList (KLV-LIVE-002)', () => {
  it('takes the plain list, not the one Klaviyo gives first', () => {
    expect(
      mainList(
        ['Email List (Sunscreen)', 'Suppress list Bounced', 'Email List'].map(
          list
        )
      )?.name
    ).toBe('Email List')
  })
  it('still takes a longer name when there is no plain one', () => {
    expect(mainList([list('Email List (Sunscreen)')])?.name).toBe(
      'Email List (Sunscreen)'
    )
  })
  it('still puts a newsletter first', () => {
    expect(mainList([list('Email List'), list('Our newsletter')])?.name).toBe(
      'Our newsletter'
    )
  })
})
