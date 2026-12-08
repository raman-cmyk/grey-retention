import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { stateWords } from './page-model'

describe('popup provider state presentation', () => {
  it.each(['paused', 'archived'] as const)(
    'does not claim a %s form is off until the provider confirms',
    (status) => {
      const popup = {
        status,
        revision: 1,
        publishedRevision: 1,
        klaviyo: {
          formId: 'F1',
          state: 'held' as const,
          note: 'Could not confirm.',
          syncedAt: null
        }
      }
      expect(stateWords(popup)).toContain('Waiting:')
      expect(
        stateWords({ ...popup, klaviyo: { ...popup.klaviyo, state: 'off' } })
      ).toMatch(/^(Off|Archived)/)
    }
  )
})
