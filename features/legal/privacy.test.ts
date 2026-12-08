// @vitest-environment node
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { missingFields } from './drafts'
import { privacyContact, privacyPolicy } from './privacy'

/** PRIVACY-PUBLISH: the published Privacy Policy. */
const words = [
  privacyPolicy.title,
  ...privacyPolicy.sections.flatMap((s) => [s.heading, ...s.paragraphs])
].join('\n')

describe('the published Privacy Policy (PRIVACY-PUBLISH)', () => {
  it('is complete: no draft notice and no field left for Raman', () => {
    expect(privacyPolicy.title).toBe('Privacy Policy')
    expect(privacyPolicy.draftNotice).toBeUndefined()
    expect(missingFields(privacyPolicy)).toEqual([])
    expect(words).not.toMatch(/NEEDS RAMAN|Draft for review/)
  })

  it('names a contact for privacy requests', () => {
    expect(privacyContact).toMatch(/^[^@\s]+@[^@\s]+\.[a-z]+$/)
    expect(words).toContain(privacyContact)
  })

  it('explains the Meta ad account: read only, what is read, how to disconnect', () => {
    const meta = privacyPolicy.sections.find((s) => /Meta/.test(s.heading))
    const text = meta!.paragraphs.join('\n')
    expect(text).toContain('ads_read')
    expect(text).toMatch(/never ask to create, change, pause or delete ads/)
    expect(text).toMatch(/spend, impressions, clicks, purchases/)
    expect(text).toMatch(/disconnect Meta at any time/)
    expect(text).toMatch(/do not sell it/)
  })

  it('is public: shown without a switch, not hidden from search, not guarded by sign-in', async () => {
    const { default: Page, metadata } = await import(
      '@/app/(auth)/privacy/page'
    )
    expect(Page().props.draft).toBe(privacyPolicy)
    expect(metadata.robots).toBeUndefined()
    expect(readFileSync('proxy.ts', 'utf8')).not.toMatch(/\/privacy/)
  })
})
