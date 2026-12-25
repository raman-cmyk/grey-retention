// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  manualSubscriptions,
  manualSignupDomains,
  manualBrandForSender
} from './manual-subscriptions'
const header = [
  'Website',
  'Open site',
  'Batch',
  'Operator code',
  'Outcome',
  'Notes',
  'Date (Nepal)',
  'Brand domain',
  'Sender domains',
  'Queue check',
  'Brand fit'
]
const row = (
  name: string,
  outcome: string,
  domain = '',
  sender = '',
  rating = 'Exemplary emails'
) => [name, '', '', '', outcome, '', '', domain, sender, '', rating]
describe('manual subscriptions', () => {
  it('admits only Exemplary brands and excludes every lower or missing rating', () => {
    const brands = manualSubscriptions([
      header,
      row(
        'Northwind',
        'Subscribed',
        'northwind.example',
        'news.northwind.example',
        'Exemplary emails'
      ),
      row('Unresolved', 'Subscribed'),
      ...[
        'Should outreach',
        'Decent emails',
        '',
        'Exemplary',
        'exemplary emails'
      ].map((rating, i) =>
        row(
          'Unapproved ' + i,
          'Subscribed',
          `unapproved${i}.example`,
          '',
          rating
        )
      ),
      row('Already subscribed', 'Error', 'existing.example'),
      row('Error', 'Error', 'bad.example', '', ''),
      row('Unvisited', '', 'later.example', '', '')
    ])
    expect(brands.map((b) => [b.name, b.domain])).toEqual([
      ['Northwind', 'northwind.example'],
      ['Unresolved', ''],
      ['Already subscribed', 'existing.example']
    ])
    expect(
      manualBrandForSender(brands, 'hello@news.northwind.example')?.name
    ).toBe('Northwind')
    expect(
      manualBrandForSender(brands, 'hello@notnorthwind.example')
    ).toBeUndefined()
  })
  it('blocks conflicting duplicate approvals and tracks unapproved domains for legacy fallback denial', () => {
    const values = [
      header,
      row('Northwind', 'Subscribed', 'northwind.example'),
      row(
        'Northwind duplicate',
        'Subscribed',
        'northwind.example',
        '',
        'Decent emails'
      )
    ]
    expect(manualSubscriptions(values)).toEqual([])
    expect(manualSignupDomains(values)).toEqual(new Set(['northwind.example']))
  })
  it('does not let blank queue duplicates erase an explicit approval, while clearing that approval still blocks the brand', () => {
    const approved = row('Northwind', 'Subscribed', 'northwind.example')
    const queued = row('northwind.example', '', 'northwind.example', '', '')
    for (const rows of [
      [approved, queued],
      [queued, approved]
    ])
      expect(
        manualSubscriptions([header, ...rows]).map((b) => b.domain)
      ).toEqual(['northwind.example'])
    approved[10] = ''
    expect(manualSubscriptions([header, approved, queued])).toEqual([])
  })
  it('normalizes actual URLs, merges duplicate domains and refuses shared sender ambiguity', () => {
    const brands = manualSubscriptions([
      header,
      row(
        'Northwind',
        'Subscribed',
        'https://www.northwind.example/path',
        'delivery.example'
      ),
      row('Northwind again', 'Subscribed', 'northwind.example'),
      row('Other', 'Subscribed', 'other.example', 'delivery.example')
    ])
    expect(brands).toHaveLength(2)
    expect(
      manualBrandForSender(brands, 'news@delivery.example')
    ).toBeUndefined()
    expect(
      manualBrandForSender(brands, 'news@northwind.example.evil.example')
    ).toBeUndefined()
  })
  it('requires the actual manual schema', () => {
    expect(() => manualSubscriptions([['Wrong']])).toThrow(
      'manual_signup_schema_invalid'
    )
  })
})
