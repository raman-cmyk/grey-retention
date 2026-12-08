// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { editedCampaign } from './campaign-content'
import { sendInstant } from './campaign-contract'
const draft = {
  subject: 'Original subject',
  preview: 'Original preview',
  html: '<html><head><title>Old</title></head><body><div data-replica-preview>Old preview</div><a href="https://brand.example/p">Shop</a><p>{% unsubscribe %}</p></body></html>',
  links: ['https://brand.example/p']
}
const edits = {
  subject: 'New subject',
  preview: 'New preview',
  links: [{ from: draft.links[0]!, to: 'https://brand.example/new' }],
  date: '2027-04-01',
  time: '10:00',
  audience: 'Engaged90'
}
describe('campaign edit and scheduling snapshot', () => {
  it('updates subject, preheader and destinations without changing the checked design or legal tags', () => {
    const result = editedCampaign(draft, edits, 'https://brand.example')
    expect(result.html).toContain('<title>New subject</title>')
    expect(result.html).toContain('>New preview</div>')
    expect(result.html).toContain('href="https://brand.example/new"')
    expect(result.html).toContain('{% unsubscribe %}')
    expect(result.html).toContain('>Shop</a>')
  })
  it.each([
    'https://foreign.example/product',
    'javascript:alert(1)',
    'https://brand.example:444/p',
    'https://name:pass@brand.example/p'
  ])('rejects an unsafe or foreign destination %s', (url) => {
    expect(() =>
      editedCampaign(
        draft,
        { ...edits, links: [{ from: draft.links[0]!, to: url }] },
        'https://brand.example'
      )
    ).toThrow()
  })
  it('does not silently drop or replace links that are not part of the generated design', () => {
    expect(() =>
      editedCampaign(draft, { ...edits, links: [] }, 'https://brand.example')
    ).toThrow('every link')
    expect(() =>
      editedCampaign(
        draft,
        {
          ...edits,
          links: [
            {
              from: 'https://brand.example/other',
              to: 'https://brand.example/new'
            }
          ]
        },
        'https://brand.example'
      )
    ).toThrow()
  })
  it('resolves the selected store time rather than the browser or server timezone', () => {
    expect(sendInstant(edits, 'Asia/Kathmandu', Date.parse('2027-03-01'))).toBe(
      '2027-04-01T04:15:00.000Z'
    )
  })
  it('blocks past times and DST gaps or ambiguous times', () => {
    expect(() => sendInstant(edits, 'UTC', Date.parse('2027-04-02'))).toThrow(
      '15 minutes'
    )
    expect(() =>
      sendInstant(
        { ...edits, date: '2027-03-14', time: '02:30' },
        'America/New_York',
        0
      )
    ).toThrow('does not exist')
    expect(() =>
      sendInstant(
        { ...edits, date: '2027-11-07', time: '01:30' },
        'America/New_York',
        0
      )
    ).toThrow('occurs twice')
  })
})
