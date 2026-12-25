// @vitest-environment node
import { describe, it, expect } from 'vitest'
import {
  manualSubscriptions,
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
  rating = ''
) => [name, '', '', '', outcome, '', '', domain, sender, '', rating]
describe('manual subscriptions', () => {
  it('admits every subscribed rating, retains unresolved names and excludes errors or untouched rows', () => {
    const brands = manualSubscriptions([
      header,
      row(
        'Northwind',
        'Subscribed',
        'northwind.example',
        'news.northwind.example',
        'Should outreach'
      ),
      row('Unresolved', 'Subscribed'),
      row('Error', 'Error', 'bad.example'),
      row('Unvisited', '', 'later.example')
    ])
    expect(brands.map((b) => [b.name, b.domain])).toEqual([
      ['Northwind', 'northwind.example'],
      ['Unresolved', '']
    ])
    expect(
      manualBrandForSender(brands, 'hello@news.northwind.example')?.name
    ).toBe('Northwind')
    expect(
      manualBrandForSender(brands, 'hello@notnorthwind.example')
    ).toBeUndefined()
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
