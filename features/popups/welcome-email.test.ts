import { describe, expect, it } from 'vitest'
import {
  welcomeEmailHtml,
  welcomeEmailText,
  welcomeFromFlows
} from './welcome-email'

const email = {
  brandName: 'Sample Store',
  code: 'WELCOME20',
  percent: 20,
  primary: '#2f5d46',
  onPrimary: '#ffffff',
  shopUrl: 'https://shop.example.com'
}

describe('the popup welcome email (POP-AUTO-102)', () => {
  it('reads what the list’s flows mean', () => {
    const flow = (status: 'live' | 'draft' | 'manual', archived = false) => ({
      id: 'F1',
      name: 'Welcome series',
      status,
      archived
    })
    expect(welcomeFromFlows([flow('draft'), flow('live')])).toEqual({
      state: 'live',
      name: 'Welcome series',
      ours: false
    })
    expect(welcomeFromFlows([flow('manual')])).toEqual({
      state: 'off',
      name: 'Welcome series'
    })
    expect(welcomeFromFlows([flow('live', true)])).toEqual({ state: 'missing' })
    expect(welcomeFromFlows([])).toEqual({ state: 'missing' })
  })

  it('sends the code, a button to the store and Klaviyo’s unsubscribe and address', () => {
    const html = welcomeEmailHtml(email)
    expect(html).toContain('WELCOME20')
    expect(html).toContain('Here is your 20% off code')
    expect(html).toContain('href="https://shop.example.com"')
    expect(html).toContain('{% unsubscribe_url %}')
    expect(html).toContain('{{ organization.full_address }}')
    const text = welcomeEmailText(email)
    expect(text).toContain('Here is your 20% off code: WELCOME20')
    expect(text).toContain('Unsubscribe: {% unsubscribe_url %}')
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
