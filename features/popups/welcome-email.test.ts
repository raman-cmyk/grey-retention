import { describe, expect, it } from 'vitest'
import { parseContent, sendsCodeByEmail } from './content'
import {
  welcomeEmailHtml,
  welcomeEmailText,
  welcomeFromFlows,
  welcomeSendsCode,
  withDelivery
} from './welcome-email'

const email = {
  brandName: 'Sample Store',
  code: 'WELCOME20',
  offer: '20% off',
  primary: '#2f5d46',
  onPrimary: '#ffffff',
  shopUrl: 'https://shop.example.com'
}

describe('the popup welcome email (POP-AUTO-102)', () => {
  it('reads the store’s own flows on the list: never as GROS’s welcome email', () => {
    const flow = (
      status: 'live' | 'draft' | 'manual',
      archived = false,
      name = 'Welcome series'
    ) => ({ id: 'F1', name, status, archived })
    const ours = 'GROS · Popup welcome (WELCOME20)'
    expect(welcomeFromFlows([flow('draft'), flow('live')], ours)).toEqual({
      state: 'other',
      name: 'Welcome series',
      live: true
    })
    expect(welcomeFromFlows([flow('manual')], ours)).toEqual({
      state: 'other',
      name: 'Welcome series',
      live: false
    })
    // GROS’s own flow (not yet recorded) is not "the store’s own".
    expect(welcomeFromFlows([flow('live', false, ours)], ours)).toEqual({
      state: 'missing'
    })
    expect(welcomeFromFlows([flow('live', true)], ours)).toEqual({
      state: 'missing'
    })
    expect(welcomeFromFlows([], ours)).toEqual({ state: 'missing' })
  })

  it('shows the code on screen until GROS’s welcome email for this code is on', () => {
    const content = parseContent({
      offer: {
        mode: 'code',
        codeId: '00000000-0000-4000-8000-000000000001',
        code: 'WELCOME20',
        percent: 20
      },
      success: { showCode: false }
    }).content
    expect(sendsCodeByEmail(content)).toBe(true)
    expect(withDelivery(content, false).success).toEqual({ showCode: true })
    expect(withDelivery(content, true)).toBe(content)
    expect(welcomeSendsCode({ state: 'live', name: 'x', flowId: 'F' })).toBe(
      true
    )
    for (const w of [
      { state: 'draft', name: 'x', flowId: 'F' },
      { state: 'other', name: 'Welcome series', live: true },
      { state: 'needs_update', oldCode: 'OLD10' },
      { state: 'missing' },
      null
    ] as const)
      expect(welcomeSendsCode(w)).toBe(false)
    // The owner's own "Shown on screen" stays as it is.
    const shown = { ...content, success: { showCode: true } }
    expect(withDelivery(shown, false)).toBe(shown)
  })

  it('sends the code, a button to the store and Klaviyo’s unsubscribe and address', () => {
    const html = welcomeEmailHtml(email)
    expect(html).toContain('WELCOME20')
    expect(html).toContain('Here is your 20% off</h1>')
    expect(html).toContain('href="https://shop.example.com"')
    expect(html).toContain('{% unsubscribe_url %}')
    expect(html).toContain('{{ organization.full_address }}')
    const text = welcomeEmailText(email)
    expect(text).toContain('Here is your 20% off. Your code: WELCOME20.')
    expect(text).toContain('Unsubscribe: {% unsubscribe_url %}')
  })

  it('ends with the footer the owner chose, instead of the plain line', () => {
    const html = welcomeEmailHtml(email, '<p>Chosen {% unsubscribe %}</p>')
    expect(html).toContain('<p>Chosen {% unsubscribe %}</p>')
    expect(html).not.toContain('unsubscribe_url')
  })

  it('says what the code gives, and what it is not valid on (POP-OFFER-202)', () => {
    const gift = {
      ...email,
      offer: 'Free lip balm',
      terms: 'Not valid on gift cards.'
    }
    expect(welcomeEmailHtml(gift)).toContain('Here is your free lip balm</h1>')
    expect(welcomeEmailHtml(gift)).toContain('Not valid on gift cards.')
    expect(welcomeEmailText(gift)).toContain(
      'Here is your free lip balm. Your code: WELCOME20.'
    )
    expect(welcomeEmailHtml({ ...email, offer: '{{ x }}' })).not.toContain(
      '{{ x }}'
    )
  })

  it('sends each shopper their own offer, and only a code they have', () => {
    const html = welcomeEmailHtml(email)
    // Theirs first, else the new visitor's.
    expect(html.indexOf("{% if person|lookup:'GROS offer' %}")).toBeLessThan(
      html.indexOf('Here is your 20% off')
    )
    expect(html).toContain("{{ person|lookup:'GROS code' }}")
    expect(html).toContain("{% if person|lookup:'GROS code' %}")
    expect(html).toContain('No code needed.')
    for (const text of [html, welcomeEmailText(email)])
      expect(text.match(/{% if/g)).toHaveLength(text.match(/{% endif/g)!.length)
  })

  it('never lets brand words become markup or Klaviyo template code', () => {
    const html = welcomeEmailHtml({
      ...email,
      brandName: '<b>Evil</b> {{ person.email }} {% if %}',
      primary: 'red;background:url(x)',
      shopUrl: 'javascript:alert(1)'
    })
    expect(html).not.toContain('<b>Evil</b>')
    expect(html).not.toContain('{{ person.email }}')
    expect(html).not.toContain('{% if %}')
    expect(html).not.toContain('javascript:')
    expect(html).toContain('#14401f')
    expect(welcomeEmailText({ ...email, brandName: '{{ x }}' })).not.toContain(
      '{{ x }}'
    )
  })
})
