import { describe, expect, it } from 'vitest'
import { parseContent } from './content'
import {
  draftReducer,
  mergeEdit,
  same,
  startDraft,
  typingMs,
  type DraftState
} from './draft-history'
import type { PopupDraft } from './draft-recovery'

const content = () => parseContent({}).content
const draft = (): PopupDraft => ({
  name: 'Popup',
  content: content(),
  origins: '',
  include: '',
  exclude: ''
})
const name = (state: DraftState, value: string, at: number) =>
  draftReducer(state, { type: 'change', next: { name: value }, at })

describe('the editor’s history', () => {
  it('groups typing in one field until a pause', () => {
    let s = startDraft(draft(), 1, false)
    s = name(s, 'A', 0)
    s = name(s, 'AB', 100)
    s = name(s, 'ABC', 100 + typingMs)
    expect(s.past.map((d) => d.name)).toEqual(['Popup', 'AB'])
  })
  it('never groups switches, and ignores a change that changes nothing', () => {
    const start = startDraft(draft(), 1, false)
    const teaser = (s: DraftState, on: boolean) =>
      draftReducer(s, {
        type: 'change',
        at: 0,
        next: {
          content: {
            ...s.draft.content,
            display: { ...s.draft.content.display, teaser: on }
          }
        }
      })
    const on = start.draft.content.display.teaser
    expect(teaser(start, on)).toBe(start)
    expect(teaser(teaser(start, !on), on).past).toHaveLength(2)
  })
  it('drops the step when he types back to where he began', () => {
    const s = name(name(startDraft(draft(), 1, false), 'P', 0), 'Popup', 10)
    expect(s.past).toHaveLength(0)
    expect(same(s.draft, s.saved)).toBe(true)
  })
  it('starts clean after a newer saved version is loaded', () => {
    const s = draftReducer(name(startDraft(draft(), 1, false), 'X', 0), {
      type: 'load',
      saved: draft(),
      revision: 2,
      prefilled: false
    })
    expect([s.past, s.future, s.revision]).toEqual([[], [], 2])
  })
})

describe('an edit by GROS on a draft that moved on', () => {
  const headed = (heading: string, body = 'Body') => {
    const c = content()
    return { ...c, values: { ...c.values, heading, body } }
  }
  it('keeps both changes, and the owner’s where they meet', () => {
    const merged = mergeEdit(
      headed('Old'),
      headed('GROS', 'GROS body'),
      headed('Old', 'Mine')
    )!
    expect(merged.values.heading).toBe('GROS')
    expect(merged.values.body).toBe('Mine')
  })
  it('gives up when nothing of it is left or the offer changed', () => {
    expect(mergeEdit(headed('Old'), headed('GROS'), headed('Mine'))).toBeNull()
    expect(
      mergeEdit(headed('Old'), headed('GROS'), {
        ...headed('Old'),
        offer: {
          mode: 'code',
          codeId: '00000000-0000-4000-8000-000000000015',
          code: 'WELCOME15',
          percent: 15
        }
      })
    ).toBeNull()
  })
})
