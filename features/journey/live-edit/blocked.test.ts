import { expect, it } from 'vitest'
import { withoutBlocked } from './blocked'
import type { LiveChange } from './draft'

const change = (what: unknown) => ({ id: 'x', what }) as LiveChange
const rules = [
  {
    id: 'r',
    kind: 'dont' as const,
    rule: 'Never say “cheap”',
    words: ['cheap'],
    revision: 1
  }
]

it('leaves out a live flow change with a blocked word, and says so (BRAND-RULES-001)', () => {
  const good = change({ kind: 'subject', from: 'Cheap', to: 'Good value' })
  const wait = change({ kind: 'wait', from: 60, to: 120 })
  const result = withoutBlocked(
    {
      made: [
        good,
        wait,
        change({ kind: 'subject', from: null, to: 'So cheap!' }),
        change({
          kind: 'email',
          template: 't',
          edits: [{ do: 'words', at: 0, from: 'a', to: 'Cheap today' }]
        })
      ],
      problems: ['First.']
    },
    rules
  )
  expect(result.made).toEqual([good, wait])
  expect(result.problems).toEqual([
    'First.',
    '“cheap” is in your don’ts, so I left that change out.'
  ])
})
