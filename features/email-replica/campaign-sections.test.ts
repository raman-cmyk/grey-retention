// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { campaignEditSchema, type CampaignEdits } from './campaign-contract'
import { editedCampaign } from './campaign-content'
import {
  campaignCopyFields,
  campaignSectionLocations
} from './campaign-sections'

const draft = {
  subject: 'Daily routine',
  preview: 'Meet the basics',
  links: ['https://brand.example/shop'],
  html: '<html><body><table><tr data-replica-section="1"><td>A gentle routine</td></tr><tr><td><table data-gr-section="2"><tr><td>Shop the collection <a href="https://brand.example/shop">Shop now</a></td></tr></table></td></tr><tr><td>{% unsubscribe %}</td></tr></table></body></html>'
}
const edits: CampaignEdits = {
  subject: 'The everyday routine',
  preview: 'Two simple steps',
  date: '',
  time: '10:00',
  audience: '',
  links: [{ from: draft.links[0]!, to: draft.links[0]! }],
  sections: [
    {
      kind: 'Reviews',
      after: 0,
      heading: 'A note from a customer',
      body: 'I use this every day.',
      link: 'https://brand.example/reviews',
      cta: 'Read reviews'
    }
  ]
}
describe('reference email copy edits', () => {
  it('edits approved Claude copy and adds a section at a stable email row', () => {
    const claudeDraft = {
      ...draft,
      html: `<table><tr><td><h1 data-gros-copy="headline">A gentle routine</h1></td></tr>
        <tr><td><a href="https://brand.example/shop" data-gros-copy="cta">Shop now</a></td></tr>
        <tr><td>{% unsubscribe %}</td></tr></table>`
    }
    expect(campaignCopyFields(claudeDraft.html)).toEqual([
      { position: 0, kind: 'Heading', text: 'A gentle routine' },
      { position: 1, kind: 'Link text', text: 'Shop now' }
    ])
    expect(campaignSectionLocations(claudeDraft.html)).toEqual([
      { position: 0, label: 'A gentle routine' },
      { position: 1, label: 'Shop now' }
    ])
    const updated = editedCampaign(
      claudeDraft,
      { ...edits, copy: [{ position: 1, text: 'Explore the routine' }] },
      'https://brand.example'
    )
    expect(updated.html).toMatch(
      /A gentle routine[\s\S]*data-gros-added-section[\s\S]*Explore the routine[\s\S]*\{% unsubscribe %\}/
    )
  })
  it('revises only the selected plain-text line and keeps the link and delivery footer', () => {
    expect(campaignCopyFields(draft.html)).toEqual([
      { position: 0, kind: 'Text', text: 'A gentle routine' },
      { position: 1, kind: 'Text', text: 'Shop the collection' },
      { position: 2, kind: 'Link text', text: 'Shop now' }
    ])
    const edited = editedCampaign(
      draft,
      {
        ...edits,
        copy: [{ position: 2, text: 'Shop <your> routine' }]
      },
      'https://brand.example'
    )
    expect(edited.html).toContain(
      '<a href="https://brand.example/shop">Shop &lt;your&gt; routine</a>'
    )
    expect(edited.html).toContain('{% unsubscribe %}')
    expect(edited.html).toContain('Shop the collection ')
  })
  it('rejects missing or repeated copy positions and template variables', () => {
    const change = { position: 0, text: 'Take it easy' }
    expect(() =>
      editedCampaign(
        draft,
        { ...edits, copy: [change, change] },
        'https://brand.example'
      )
    ).toThrow('The selected copy changed')
    expect(() =>
      editedCampaign(
        draft,
        { ...edits, copy: [{ ...change, position: 3 }] },
        'https://brand.example'
      )
    ).toThrow('The selected copy changed')
    expect(
      campaignEditSchema.safeParse({
        ...edits,
        copy: [{ ...change, text: '{{ first_name }}' }]
      }).success
    ).toBe(false)
  })
})
describe('reference email section edits', () => {
  it('inserts sections at the selected table row without replacing source content or footer', () => {
    expect(campaignSectionLocations(draft.html)).toEqual([
      { position: 0, label: 'A gentle routine' },
      { position: 1, label: 'Shop the collection Shop now' }
    ])
    const edited = editedCampaign(draft, edits, 'https://brand.example')
    expect(edited.html).toMatch(
      /A gentle routine[\s\S]*data-gros-added-section[\s\S]*I use this every day\.[\s\S]*Shop the collection[\s\S]*\{% unsubscribe %\}/
    )
    expect(edited.links).toEqual([
      'https://brand.example/shop',
      'https://brand.example/reviews'
    ])
  })
  it('keeps multiple added sections in the requested order and escapes user copy', () => {
    const first = edits.sections![0]!
    const edited = editedCampaign(
      draft,
      {
        ...edits,
        sections: [
          { ...first, heading: 'First addition', body: '<img src=example>' },
          { ...first, heading: 'Second addition' }
        ]
      },
      'https://brand.example'
    )
    expect(edited.html).toMatch(
      /First addition[\s\S]*&lt;img src=example&gt;[\s\S]*Second addition/
    )
  })
  it('refuses stale placements, off-brand links and template syntax', () => {
    const first = edits.sections![0]!
    expect(() =>
      editedCampaign(
        draft,
        { ...edits, sections: [{ ...first, after: 3 }] },
        'https://brand.example'
      )
    ).toThrow('position is no longer available')
    expect(() =>
      editedCampaign(
        draft,
        {
          ...edits,
          sections: [{ ...first, link: 'https://different.example/' }]
        },
        'https://brand.example'
      )
    ).toThrow('brand website')
    expect(
      campaignEditSchema.safeParse({
        ...edits,
        sections: [{ ...first, body: '{{ person.email }}' }]
      }).success
    ).toBe(false)
  })
})
