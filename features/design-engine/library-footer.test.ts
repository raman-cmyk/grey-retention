import { describe, expect, it } from 'vitest'
import type { Blueprint, Item, Section } from './blueprint'
import { dropFooter } from './library-copy'

const section = (ordinal: number, kind: string, items: Item[] = []) =>
  ({ ordinal, kind, items }) as unknown as Section
const email = (sections: Section[]) => ({ sections }) as unknown as Blueprint
const line = (tag?: string) =>
  ({
    type: 'text',
    role: 'legal',
    runs: [{ text: 'Unsubscribe', tag }]
  }) as unknown as Item

describe('dropFooter (the owner chose one footer for every email)', () => {
  it('takes the original footer, and any other unsubscribe line, out of both', () => {
    const source = email([
      section(0, 'hero'),
      section(1, 'text', [line()]),
      section(2, 'footer')
    ])
    const target = email([
      section(0, 'hero'),
      section(1, 'text', [line('unsubscribe')]),
      section(2, 'footer')
    ])
    const cut = dropFooter(source, target)!
    expect(cut.source.sections.map((s) => s.ordinal)).toEqual([0])
    expect(cut.target.sections.map((s) => s.ordinal)).toEqual([0])
  })

  it('leaves an email without a footer, or with nothing else, as it is', () => {
    const none = email([section(0, 'hero')])
    expect(dropFooter(none, none)).toBeNull()
    const only = email([section(0, 'footer')])
    expect(dropFooter(only, only)).toBeNull()
  })
})
