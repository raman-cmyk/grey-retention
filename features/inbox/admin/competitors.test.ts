// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
vi.mock('@/lib/supabase/server', () => ({ createClient: vi.fn() }))
import { collectorOf } from './competitors'

const mailbox = {
  last_polled_at: '2026-12-04T09:05:00Z',
  last_error_code: null,
  paused_until: null
}

describe('collectorOf (GROS-INS-003)', () => {
  it('names the sample inbox when no Gmail login is set', () => {
    expect(collectorOf({}, mailbox)).toEqual({
      inbox: 'sample',
      address: 'capture@inbox.example',
      reason: null,
      observer: false,
      lastReadAt: '2026-12-04T09:05:00Z',
      lastError: null,
      pausedUntil: null
    })
  })

  it('shows the Gmail address, never its app password', () => {
    const password = 'abcd efgh ijkl mnop'
    const collector = collectorOf(
      {
        INBOX_IMAP_USER: 'Collector@gmail.com',
        INBOX_IMAP_APP_PASSWORD: password,
        NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co'
      },
      null
    )
    expect(collector).toMatchObject({
      inbox: 'gmail',
      address: 'collector@gmail.com',
      lastReadAt: null
    })
    expect(JSON.stringify(collector)).not.toMatch(/abcd|mnop/)
  })

  it('says why the inbox is not set up', () => {
    expect(
      collectorOf(
        {
          INBOX_IMAP_USER: 'not-an-address',
          INBOX_IMAP_APP_PASSWORD: 'abcdefghijklmnop',
          NEXT_PUBLIC_SUPABASE_URL: 'https://project.supabase.co'
        },
        mailbox
      )
    ).toMatchObject({
      inbox: 'unset',
      address: null,
      reason: 'INBOX_IMAP_USER must be the Gmail address of the inbox.'
    })
  })
})
