// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { readPage } from './pages'
import {
  isPrivacyPolicyUrl,
  privacyPolicyFromPage,
  storePolicyUrl
} from './privacy'

const domain = 'store.example'
const page = (html: string, url = `https://${domain}/`) =>
  readPage(html, url, 'home')

describe('onboarding privacy-policy discovery', () => {
  it('keeps the exact visible policy destination and its source page', () => {
    expect(
      privacyPolicyFromPage(
        page(
          '<footer><a href="/policies/privacy-policy#data">Privacy policy</a></footer>'
        ),
        domain
      )
    ).toEqual({
      url: 'https://store.example/policies/privacy-policy',
      page: 'https://store.example/',
      label: 'Privacy policy'
    })
  })

  it('uses the store’s label for a nonstandard route and prefers it to a path-only match', () => {
    expect(
      privacyPolicyFromPage(
        page(
          '<a href="/privacy">Legal</a><a href="https://www.store.example/legal/data?lang=en">Privacy notice</a>'
        ),
        domain
      )?.url
    ).toBe('https://www.store.example/legal/data?lang=en')
  })

  it('finds a conventional policy path without requiring English anchor text', () => {
    expect(
      privacyPolicyFromPage(
        page('<a href="/policies/privacy-policy">Confidentialité</a>'),
        domain
      )?.url
    ).toBe('https://store.example/policies/privacy-policy')
  })

  it('never invents a route for a store with no policy link or only hidden placeholders', () => {
    expect(
      privacyPolicyFromPage(page('<a href="/about">About</a>'), domain)
    ).toBeNull()
    expect(
      privacyPolicyFromPage(
        page(
          '<a hidden href="/privacy">Privacy</a><a href="#privacy">Privacy policy</a><a href="/">Privacy</a>'
        ),
        domain
      )
    ).toBeNull()
  })

  it.each([
    ['Do not sell my personal information', '/pages/privacy-choices'],
    ['Privacy choices', '/privacy-center'],
    ['Privacy settings', '/preferences'],
    ['Cookie policy', '/cookies'],
    ['Opt out', '/privacy-policy']
  ])('does not confuse %s with the policy', (label, href) => {
    expect(
      privacyPolicyFromPage(page(`<a href="${href}">${label}</a>`), domain)
    ).toBeNull()
  })

  it.each([
    'http://store.example/privacy',
    'https://other.example/privacy',
    'https://store.example.evil.test/privacy',
    'https://evilstore.example/privacy',
    'https://owner@store.example/privacy',
    'https://store.example:8443/privacy',
    'https://store.example/priv%0aacy',
    'https://store.example/pri\\vacy',
    'javascript:alert(1)',
    'data:text/html,privacy',
    'https://store.example/' + 'a'.repeat(500)
  ])('rejects an invalid or untrusted destination: %s', (href) => {
    expect(
      privacyPolicyFromPage(
        page(`<a href="${href}">Privacy policy</a>`),
        domain
      )
    ).toBeNull()
    expect(storePolicyUrl(href, domain)).toBeNull()
  })

  it('requires the captured source page to belong to the current store too', () => {
    expect(
      privacyPolicyFromPage(
        page(
          '<a href="https://store.example/privacy">Privacy policy</a>',
          'https://other.example/'
        ),
        domain
      )
    ).toBeNull()
    expect(
      storePolicyUrl('https://store.example/privacy', 'store.example/path')
    ).toBeNull()
    expect(isPrivacyPolicyUrl('https://store.example/privacy-choices')).toBe(
      false
    )
  })
})
