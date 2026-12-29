import type { FlowDefinition } from '@/lib/providers/klaviyo/flow-definitions'
import type { LiveChange } from './draft'

/** What the owner has to know before a push: who gets what. */
export function pushNotes(
  flow: FlowDefinition,
  changes: LiveChange[],
  dragAndDrop: boolean
): { title: string; words: string }[] {
  const has = (...kinds: LiveChange['what']['kind'][]) =>
    changes.some((c) => kinds.includes(c.what.kind))
  const words = changes.filter((c) =>
    ['subject', 'preview', 'body', 'email'].includes(c.what.kind)
  )
  const tests = [
    ...new Set(
      words.flatMap((c) => {
        const a = flow.actions.get(c.step)
        return a?.kind === 'message' && a.testing ? [c.place] : []
      })
    )
  ]
  return [
    ...(words.length
      ? [
          {
            title: 'New words and look',
            words: 'For everyone who has not got this message yet'
          }
        ]
      : []),
    ...(has('wait')
      ? [
          {
            title: 'New timing',
            words: 'For people who enter the flow from now on'
          }
        ]
      : []),
    ...(tests.length
      ? [
          {
            title: 'Klaviyo’s test',
            words: `Ends for the ${tests.join(' and the ')}. The main version stays. A test cannot be started again from here.`
          }
        ]
      : []),
    ...(dragAndDrop && has('email')
      ? [
          {
            title: 'Klaviyo’s editor',
            words:
              'The changed email becomes an HTML email there, so its blocks can no longer be dragged. The old template stays in Klaviyo.'
          }
        ]
      : [])
  ]
}
