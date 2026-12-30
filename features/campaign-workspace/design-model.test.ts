import { describe, expect, it } from 'vitest'
import { pickDesigns, type CampaignDesign } from './design-model'

const design = (id: string, subject: string, other = false) =>
  ({
    id,
    subject,
    source: 'Brand',
    channel: 'email_design',
    html: '<p>x</p>',
    text: '',
    ...(other ? { otherHoliday: true } : {})
  }) as CampaignDesign
const pack = {
  name: 'Heaven',
  emails: ['one', 'two'].map((id, i) => ({
    id,
    title: id,
    thumb: null,
    htmlPreview: null,
    about: i ? 'last call' : 'welcome',
    quality: 80
  }))
}
const emails = [
  { key: 0, about: 'New year Fresh start' },
  { key: 3, about: 'New year Last call' },
  { key: 5, about: 'New year Routine' }
]
const none = { found: [], pack: null }

describe('CAMP-SEQ-PLAN-001: GROS picks the designs', () => {
  it('takes what fits from his niche, then his pack, then the rest', () => {
    const found = [
      design('niche', 'Happy new year'),
      design('spring', 'Spring garden', true)
    ]
    expect(pickDesigns(emails, { found, pack }, [])).toEqual({
      0: 'niche',
      3: 'two',
      5: 'one'
    })
    expect(pickDesigns(emails, { found, pack: null }, [])).toEqual({
      0: 'niche',
      3: 'spring',
      5: 'niche'
    })
  })
  it('counts a followed brand that fits, and never one without a design', () => {
    const followed = [
      { id: 'plain', subject: 'New year', html: null },
      { id: 'own', subject: 'New year sale', html: '<p>y</p>' }
    ]
    expect(
      pickDesigns(emails.slice(0, 1), { found: [], pack }, followed)
    ).toEqual({ 0: 'own' })
  })
  it('leaves out what he chose himself, and picks nothing from nothing', () => {
    expect(
      pickDesigns(emails.slice(1, 2), { found: [], pack }, [], ['two'])
    ).toEqual({ 3: 'one' })
    expect(pickDesigns(emails, none, [])).toEqual({})
  })
})
