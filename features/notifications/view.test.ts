import { describe, expect, it } from 'vitest'
import { noticeList, safeNoticeHref, type NoticeRow } from './view'

const row = (over: Partial<NoticeRow>): NoticeRow => ({
  id: '00000000-0000-4000-8000-0000000000a1',
  kind: 'drafts_ready',
  message: '12 of 15 drafts are in Klaviyo',
  href: '/plan',
  read_at: null,
  updated_at: '2026-11-27T03:22:00.000Z',
  ...over
})

describe('noticeList (PICK-107)', () => {
  it('shows each notice as one line with its link, store time and whether it is new', () => {
    const { items, unread } = noticeList(
      [
        row({}),
        row({
          id: '00000000-0000-4000-8000-0000000000a2',
          kind: 'results_in',
          message: 'Results are in for the Tuesday, Dec 1 email',
          href: '/plan/email/00000000-0000-4000-8000-00000000b901',
          read_at: '2026-11-27T04:00:00.000Z'
        })
      ],
      'Asia/Kathmandu'
    )
    expect(items).toEqual([
      {
        id: '00000000-0000-4000-8000-0000000000a1',
        kind: 'drafts_ready',
        line: '12 of 15 drafts are in Klaviyo',
        href: '/plan',
        unread: true,
        at: 'Nov 27, 2026 · 9:07 AM'
      },
      {
        id: '00000000-0000-4000-8000-0000000000a2',
        kind: 'results_in',
        line: 'Results are in for the Tuesday, Dec 1 email',
        href: '/plan/email/00000000-0000-4000-8000-00000000b901',
        unread: false,
        at: 'Nov 27, 2026 · 9:07 AM'
      }
    ])
    expect(unread).toBe(1)
  })

  it('lists a popup that needs attention, linked to its page (POP-AUTO-104)', () => {
    const { items } = noticeList(
      [
        row({
          kind: 'popup_alert',
          message: 'Your popup “Spring” isn’t showing on your store.',
          href: '/popups/00000000-0000-4000-8000-000000000011/ready'
        })
      ],
      'UTC'
    )
    expect(items[0]).toMatchObject({
      kind: 'popup_alert',
      href: '/popups/00000000-0000-4000-8000-000000000011/ready'
    })
  })

  it('lists a need that stopped, linked to the needs page (ONB-201)', () => {
    const { items } = noticeList(
      [
        row({
          kind: 'need_stopped',
          message: 'Your Klaviyo key stopped working',
          href: '/brand/needs'
        })
      ],
      'UTC'
    )
    expect(items[0]).toMatchObject({
      kind: 'need_stopped',
      line: 'Your Klaviyo key stopped working',
      href: '/brand/needs'
    })
  })

  it('leaves out other kinds of notice (the old review and budget notices)', () => {
    expect(
      noticeList([row({ kind: 'budget_soft_alert' })], 'UTC').items
    ).toEqual([])
  })
})

describe('safeNoticeHref', () => {
  it('opens only a page of this app, else the plan', () => {
    expect(safeNoticeHref('/plan/email/abc-1')).toBe('/plan/email/abc-1')
    for (const bad of [
      null,
      undefined,
      '',
      'https://example.com',
      '//example.com',
      '/plan//x',
      '/plan?x=1',
      'javascript:alert(1)'
    ])
      expect(safeNoticeHref(bad)).toBe('/plan')
  })
})
