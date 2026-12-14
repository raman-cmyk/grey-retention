// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { campaignHtmlPreview, campaignLinkContexts } from './campaign-preview'
import { footerHtml } from '@/features/email/blocks/klaviyo-tags'

const product = 'https://brand.example/products/daily-balm'
const draft = {
  subject: 'Daily essentials',
  preview: 'A simple routine',
  links: ['https://brand.example', product],
  html: `<html><head><title>Daily essentials</title></head><body><div data-replica-preview>A simple routine</div><a href="https://brand.example"><img src="https://brand.example/logo.png" alt="Brand logo"></a><a href="${product}"><img src="https://brand.example/balm.png" alt="Daily balm"></a><a href="${product}">Shop daily balm</a><a href="${product}">Shop daily balm</a><a href="https://competitor.example">Competitor</a><script>alert(1)</script><p>${footerHtml('klaviyo', 'Brand')}</p></body></html>`
}

describe('generated campaign HTML and destination review', () => {
  it('groups the actual CTA and image labels for each attached destination without carrying competitor links', () => {
    const contexts = campaignLinkContexts(draft)
    expect(contexts).toEqual({
      'https://brand.example': ['Brand logo image'],
      [product]: ['Daily balm image', 'Shop daily balm']
    })
    expect(contexts['https://competitor.example']).toBeUndefined()
  })
  it('shows the saved subject, preheader and brand footer as live HTML, while keeping navigation and scripts disabled', () => {
    const html = campaignHtmlPreview(
      draft,
      {
        subject: 'New saved subject',
        preview: 'New saved preview',
        links: draft.links.map((url) => ({ from: url, to: url })),
        date: '',
        time: '10:00',
        audience: ''
      },
      'https://brand.example',
      'Brand'
    )
    expect(html).toContain('<title>New saved subject</title>')
    expect(html).toContain('>New saved preview</div>')
    expect(html).toContain('Shop daily balm')
    expect(html).toContain('Your store address')
    expect(html).not.toContain('Your brand')
    expect(html).not.toContain('{{')
    expect(html).not.toContain('{%')
    expect(html).not.toContain('href=')
    expect(html).not.toContain('<script')
    expect(html).toContain('Content-Security-Policy')
  })
  it('does not build a new preview from invalid saved destination edits', () => {
    expect(() =>
      campaignHtmlPreview(
        draft,
        {
          subject: draft.subject,
          preview: draft.preview,
          links: [{ from: product, to: 'https://foreign.example' }],
          date: '',
          time: '10:00',
          audience: ''
        },
        'https://brand.example',
        'Brand'
      )
    ).toThrow()
  })
})
