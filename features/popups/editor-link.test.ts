import { describe, expect, it } from 'vitest'
import { editorLink, editorOpen } from './editor-link'

describe('a link into the editor', () => {
  it('names the part, the field and the page, and reads them back', () => {
    const open = { part: 'words', field: 'title', page: 'signup' } as const
    const link = editorLink('p1', open)
    expect(link).toBe('/popups/p1?part=words&field=title&page=signup')
    expect(
      editorOpen(Object.fromEntries(new URLSearchParams(link.split('?')[1])))
    ).toEqual(open)
    expect(editorLink('p1')).toBe('/popups/p1')
  })

  it('opens as usual for anything it does not know', () => {
    expect(editorOpen({})).toBeNull()
    expect(editorOpen({ part: 'admin' })).toBeNull()
    expect(editorOpen({ part: ['offer', 'look'] })).toBeNull()
    expect(
      editorOpen({ part: 'offer', field: '"] body', page: 'teaser' })
    ).toEqual({ part: 'offer' })
  })
})
