// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { parseContent } from './content'
import {
  clearPopupDraft,
  keepPopupDraft,
  popupDraftKey,
  popupDraftTtlMs,
  restorePopupDraft,
  stalePopupAction,
  type PopupDraft,
  type PopupDraftScope
} from './draft-recovery'

const scope: PopupDraftScope = {
  popupId: 'popup-1',
  revision: 3,
  templateVersion: 2
}
const now = 1_000_000
const draft = (): PopupDraft => ({
  name: 'My unfinished popup',
  content: parseContent({
    values: { heading: 'A new headline' },
    sources: { heading: 'owner', privacyUrl: 'owner' }
  }).content,
  origins: 'https://store.example\nhttps://www.store.example\n',
  include: '/new*\n\n',
  exclude: '/cart*\n/checkout*\n'
})
const memory = () => {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value)
    },
    removeItem: (key: string) => {
      values.delete(key)
    }
  }
}

describe('popup draft recovery', () => {
  it('round trips checked content, owner sources and exact text buffers in this revision', () => {
    const storage = memory()
    const edit = draft()
    expect(keepPopupDraft(scope, edit, storage, now)).toBe(true)
    expect(restorePopupDraft(scope, storage, now + 1)).toEqual(edit)
    expect(
      restorePopupDraft(scope, storage, now + 1)?.content.sources.privacyUrl
    ).toBe('owner')
  })

  it.each([
    { ...scope, popupId: 'popup-2' },
    { ...scope, revision: 4 },
    { ...scope, templateVersion: 3 }
  ])(
    'does not restore into a different popup/revision/template: %j',
    (current) => {
      const storage = memory()
      keepPopupDraft(scope, draft(), storage, now)
      expect(restorePopupDraft(current, storage, now + 1)).toBeNull()
    }
  )

  it('rechecks embedded scope even if an entry is copied under a newer revision key', () => {
    const storage = memory()
    keepPopupDraft(scope, draft(), storage, now)
    const newer = { ...scope, revision: 4 }
    storage.setItem(
      popupDraftKey(newer),
      storage.getItem(popupDraftKey(scope))!
    )
    expect(restorePopupDraft(newer, storage, now + 1)).toBeNull()
  })

  it('expires old entries and rejects future timestamps', () => {
    const storage = memory()
    keepPopupDraft(scope, draft(), storage, now)
    expect(restorePopupDraft(scope, storage, now + popupDraftTtlMs)).toBeNull()
    expect(storage.getItem(popupDraftKey(scope))).toBeNull()
    keepPopupDraft(scope, draft(), storage, now)
    expect(restorePopupDraft(scope, storage, now - 1)).toBeNull()
  })

  it('validates restored content instead of trusting browser storage', () => {
    const storage = memory()
    keepPopupDraft(scope, draft(), storage, now)
    const poisoned = JSON.parse(storage.getItem(popupDraftKey(scope))!)
    poisoned.draft.content.values.privacyUrl = 'javascript:alert(1)'
    storage.setItem(popupDraftKey(scope), JSON.stringify(poisoned))
    expect(restorePopupDraft(scope, storage, now + 1)).toBeNull()
    storage.setItem(popupDraftKey(scope), '{broken')
    expect(restorePopupDraft(scope, storage, now + 1)).toBeNull()
  })

  it('does not claim recovery for invalid or oversized inputs', () => {
    const storage = memory()
    expect(
      keepPopupDraft(
        scope,
        { ...draft(), include: 'x'.repeat(20_001) },
        storage,
        now
      )
    ).toBe(false)
    expect(
      keepPopupDraft({ ...scope, revision: 0 }, draft(), storage, now)
    ).toBe(false)
    const invalid = draft()
    invalid.content.values.privacyUrl = 'javascript:alert(1)'
    expect(keepPopupDraft(scope, invalid, storage, now)).toBe(false)
    expect(storage.getItem(popupDraftKey(scope))).toBeNull()
  })

  it('retains the last valid recovery copy when current content fails validation', () => {
    const storage = memory()
    const valid = draft()
    keepPopupDraft(scope, valid, storage, now)
    const invalid = draft()
    invalid.name = 'Current unsaved name'
    invalid.content.values.privacyUrl = 'javascript:alert(1)'
    expect(keepPopupDraft(scope, invalid, storage, now + 1)).toBe(false)
    expect(restorePopupDraft(scope, storage, now + 2)).toEqual(valid)
  })

  it('handles unavailable, full or nonpersistent storage without throwing', () => {
    const failure = () => {
      throw new Error('Storage unavailable')
    }
    expect(
      keepPopupDraft(scope, draft(), { ...memory(), setItem: failure }, now)
    ).toBe(false)
    expect(
      keepPopupDraft(scope, draft(), { ...memory(), getItem: failure }, now)
    ).toBe(false)
    expect(
      restorePopupDraft(scope, { ...memory(), getItem: failure }, now)
    ).toBeNull()
    expect(() =>
      clearPopupDraft(scope, { ...memory(), removeItem: failure })
    ).not.toThrow()
    expect(
      keepPopupDraft(scope, draft(), { ...memory(), setItem: vi.fn() }, now)
    ).toBe(false)
  })

  it('clears the confirmed saved revision only', () => {
    const storage = memory()
    const other = { ...scope, popupId: 'popup-2' }
    keepPopupDraft(scope, draft(), storage, now)
    keepPopupDraft(other, draft(), storage, now)
    clearPopupDraft(scope, storage)
    expect(restorePopupDraft(scope, storage, now + 1)).toBeNull()
    expect(restorePopupDraft(other, storage, now + 1)).not.toBeNull()
  })
})

describe('stale popup save actions', () => {
  it.each([
    Object.assign(new Error('unknown action'), {
      name: 'UnrecognizedActionError'
    }),
    new Error('Server Action "abc" was not found on the server.'),
    new Error('Failed to find Server Action "abc"')
  ])('recognizes deployment action mismatches: %s', (error) => {
    expect(stalePopupAction(error)).toBe(true)
  })
  it.each([
    new Error('Network failed'),
    new Error('Popup not found'),
    null,
    'network'
  ])('does not mislabel other errors as deployment mismatches: %s', (error) =>
    expect(stalePopupAction(error)).toBe(false)
  )
})
