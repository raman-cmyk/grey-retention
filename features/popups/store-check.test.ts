import { describe, expect, it, vi } from 'vitest'
import {
  hasGrosLine,
  livePopupForms,
  pagesToOpen,
  popupToolsIn
} from './store-check'

const line =
  '<script async src="https://app.example.com/api/popups/v1/embed" data-gros-store="gs_1"></script>'

describe('looking at a store’s page (POP-UX-201)', () => {
  it('finds this store’s own line, never another store’s', () => {
    expect(hasGrosLine(`<head>${line}</head>`, 'gs_1')).toBe(true)
    expect(hasGrosLine(`<head>${line}</head>`, 'gs_2')).toBe(false)
    expect(hasGrosLine('<p>/api/popups/v1/embed gs_1</p>', 'gs_1')).toBe(false)
  })
  it('names popup tools only from what the page loads, not from its words', () => {
    expect(
      popupToolsIn(
        '<script src="https://widget.privy.com/assets/widget.js"></script>'
      )
    ).toEqual(['Privy'])
    expect(
      popupToolsIn('<script>var s="https://cdn.justuno.com/vck.js";</script>')
    ).toEqual(['Justuno'])
    expect(popupToolsIn('<p>We moved from privy.com to GROS</p>')).toEqual([])
    // Klaviyo’s own script is on most stores and proves nothing.
    expect(
      popupToolsIn('<script src="https://static.klaviyo.com/onsite/js/a.js">')
    ).toEqual([])
  })
  it('opens one collection and one product of the same store only', () => {
    expect(
      pagesToOpen(
        '<a href="/collections/all">All</a><a href="/products/balm?x=1">Balm</a>',
        'https://shop.example.com/'
      )
    ).toEqual([
      'https://shop.example.com/collections/all',
      'https://shop.example.com/products/balm'
    ])
    expect(
      pagesToOpen(
        '<a class="a" href="https://evil.example/collections/all">All</a>',
        'https://shop.example.com/'
      )
    ).toEqual([])
  })
})

describe('Klaviyo’s live popups', () => {
  it('keeps the ones that open over the page, and drops embedded forms', async () => {
    const types: Record<string, string> = {
      A1: 'popup',
      B2: 'embed',
      C3: 'flyout'
    }
    const get = vi.fn(async (path: string) => {
      const one = /^\/api\/forms\/(\w+)\/form-versions/.exec(path)?.[1]
      return one
        ? { data: [{ id: '1', attributes: { form_type: types[one] } }] }
        : {
            data: [
              ...Object.keys(types).map((id) => ({
                id,
                attributes: { name: `Form ${id}`, status: 'live' }
              })),
              { id: '../bad', attributes: { name: 'x' } }
            ]
          }
    })
    expect(await livePopupForms({ get })).toEqual([
      { id: 'A1', name: 'Form A1' },
      { id: 'C3', name: 'Form C3' }
    ])
    expect(get).toHaveBeenCalledTimes(4)
    expect(get.mock.calls.every((c) => c[0].startsWith('/api/forms'))).toBe(
      true
    )
  })
})
