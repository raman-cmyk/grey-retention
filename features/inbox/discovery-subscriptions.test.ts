import { describe, expect, it } from 'vitest'
import {
  discoverySubscriptions,
  isCollectorRecipient
} from './discovery-subscriptions'
import { manualBrandForSender } from './manual-subscriptions'

describe('history scan approval mappings', () => {
  it('includes approved legacy brands without requiring a per-message review row', () => {
    const brands = discoverySubscriptions({
      emails: [],
      brands: [{ id: 'one', domain: 'northwind.example' }]
    })
    expect(
      manualBrandForSender(brands, 'news@mail.northwind.example')?.domain
    ).toBe('northwind.example')
  })
  it('keeps explicit sender aliases only for brands still in the current approved catalog', () => {
    const manual = [
      {
        id: 'one',
        name: 'Northwind',
        domain: 'northwind.example',
        senders: ['mailing.example']
      }
    ]
    expect(discoverySubscriptions({ emails: [], brands: [], manual })).toEqual(
      []
    )
    expect(
      discoverySubscriptions({ emails: [], brands: manual, manual })
    ).toEqual(manual)
    expect(
      discoverySubscriptions({
        emails: [],
        brands: [{ id: 'missing', domain: '' }],
        manual
      })
    ).toEqual([])
  })
  it('refuses ambiguous shared sender mappings instead of attributing another brand’s mail', () => {
    const manual = ['northwind.example', 'cedar.example'].map((domain) => ({
      id: domain,
      name: domain,
      domain,
      senders: ['shared.example']
    }))
    expect(
      manualBrandForSender(
        discoverySubscriptions({ emails: [], brands: manual, manual }),
        'news@shared.example'
      )
    ).toBeUndefined()
  })
})

describe('collector recipient identity', () => {
  it('accepts existing plus aliases and Gmail equivalences, and rejects a different inbox', () => {
    expect(
      isCollectorRecipient(
        'old.capture+brand@googlemail.com',
        'oldcapture@gmail.com'
      )
    ).toBe(true)
    expect(
      isCollectorRecipient(
        'oldcapture+greyobserver-one@gmail.com',
        'oldcapture@gmail.com'
      )
    ).toBe(true)
    expect(
      isCollectorRecipient('somebody@gmail.com', 'oldcapture@gmail.com')
    ).toBe(false)
    expect(
      isCollectorRecipient(
        'oldcapture@elsewhere.example',
        'oldcapture@gmail.com'
      )
    ).toBe(false)
  })
})
