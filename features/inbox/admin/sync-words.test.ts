import { describe, expect, it } from 'vitest'
import { syncWords } from './sync-words'

const step = (run: unknown) =>
  ({
    transport: 'gmail_imap',
    ready: true,
    synthetic: false,
    run,
    assets: null,
    labels: null,
    variants: null,
    confirms: null
  }) as never

describe('syncWords (GROS-INS-003)', () => {
  it('says what one read of the inbox did, in plain words', () => {
    expect(
      syncWords(
        step({
          state: 'done',
          recorded: 0,
          duplicates: 2,
          unassigned: 0,
          skipped: 0,
          more: false
        })
      )
    ).toEqual({ message: 'Read the inbox: no emails new.' })
    expect(
      syncWords(
        step({
          state: 'done',
          recorded: 1,
          duplicates: 0,
          unassigned: 0,
          skipped: 0,
          more: true
        })
      )
    ).toEqual({
      message:
        'Read the inbox: 1 email new. More are waiting: press Sync now again, or they come in the next scheduled read.'
    })
    expect(syncWords(step({ state: 'busy' }))).toEqual({
      message: 'The inbox is being read right now. Reload in a minute.'
    })
  })

  it('says why it could not read the inbox', () => {
    expect(syncWords(step({ state: 'paused' })).error).toMatch(
      /paused after Gmail refused its login/
    )
    expect(syncWords(step({ state: 'failed', code: 'timeout' }))).toEqual({
      error:
        'The inbox could not be read (timeout). Try again in a few minutes.'
    })
    expect(
      syncWords({
        transport: 'gmail_imap',
        ready: false,
        reason: 'INBOX_IMAP_USER must be the Gmail address of the inbox.'
      })
    ).toEqual({
      error:
        'The inbox is not set up: INBOX_IMAP_USER must be the Gmail address of the inbox.'
    })
  })
})
