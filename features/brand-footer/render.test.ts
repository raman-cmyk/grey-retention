import { describe, expect, it } from 'vitest'
import { renderEmail } from '@/features/blocks/render'
import type { BlockBrand } from '@/features/blocks/brand'
import { hardProblems } from '@/features/email-build/hard-checks'
import { footerProblems } from '@/features/klaviyo-push/html'
import { renderLetter } from '@/features/letter/render'
import {
  brandFooterHtml,
  footerStyles,
  withoutFooter,
  type BrandFooter
} from './render'

const brand: BlockBrand = {
  name: 'Cedar Lane',
  site: 'https://cedarlane.example',
  logo: 'https://cedarlane.example/logo.png',
  logoOnDark: 'https://cedarlane.example/logo-light.png',
  font: 'Poppins',
  ink: '#121212',
  background: '#fafafa',
  accent: '#0a5c36',
  dark: '#0b3d2e'
}
const socials = [
  { platform: 'instagram', url: 'https://www.instagram.com/cedarlane' }
]
const count = (html: string, part: string) => html.split(part).length - 1

describe('the footers an owner chooses from', () => {
  it.each(footerStyles)('$name has every part Klaviyo needs', ({ key }) => {
    const footer: BrandFooter = { style: key, socials }
    const html = brandFooterHtml(brand, footer, 'klaviyo')
    expect(footerProblems(html)).toEqual([])
    expect(withoutFooter(html)).toBe('')
  })

  it('shows the logo and the links each one promises', () => {
    const draw = (style: BrandFooter['style']) =>
      brandFooterHtml(brand, { style, socials }, 'klaviyo')
    expect(draw('simple')).not.toMatch(/<img|instagram/)
    expect(draw('logo')).toContain('logo.png')
    expect(draw('social')).toContain('https://www.instagram.com/cedarlane')
    expect(draw('logo_social')).toMatch(/logo\.png[\s\S]*instagram/)
    expect(draw('band')).toContain('logo-light.png')
  })

  it('keeps a logo address with a query readable for Klaviyo', () => {
    const logo = 'https://cedarlane.example/logo.png?v=1&width=500'
    expect(
      brandFooterHtml({ ...brand, logo }, { style: 'logo', socials }, 'klaviyo')
    ).toContain('logo.png?v=1&amp;width=500')
  })

  it('writes the name when there is no logo for that background', () => {
    const html = brandFooterHtml(
      { ...brand, logoOnDark: undefined },
      { style: 'band', socials: [] },
      'klaviyo'
    )
    expect(html).not.toContain('<img')
    expect(html).toContain('Cedar Lane')
  })

  it('never lets a name or a link write markup or a Klaviyo tag', () => {
    const html = brandFooterHtml(
      { ...brand, name: '<b>{{ person.email }}', logo: undefined },
      {
        style: 'logo_social',
        socials: [
          { platform: 'instagram', url: 'javascript:alert(1)' },
          { platform: 'made-up', url: 'https://a.example' }
        ]
      },
      'klaviyo'
    )
    expect(html).not.toMatch(/<b>|\{\{ person|javascript|a\.example/)
  })

  it('ends a block email and a letter with the same footer, once', () => {
    const chosen = { ...brand, footer: { style: 'band' as const, socials } }
    const footer = brandFooterHtml(brand, chosen.footer, 'klaviyo')
    const email = renderEmail({
      brand: chosen,
      mode: 'klaviyo',
      subject: 'New',
      preheader: 'Look',
      blocks: [
        {
          type: 'cta',
          content: { label: 'Shop now', url: 'https://cedarlane.example' }
        }
      ]
    })
    const letter = renderLetter(
      {
        subject: 'Hi',
        body: ['Hello there.'],
        links: [],
        signoff: 'Thanks',
        signature: 'Sam'
      } as unknown as Parameters<typeof renderLetter>[0],
      { brand: chosen, mode: 'klaviyo' }
    ).html
    for (const html of [email, letter]) {
      expect(count(html, footer)).toBe(1)
      expect(count(html, '{% unsubscribe')).toBe(1)
    }
    expect(
      hardProblems(email, {
        maxDiscountPercent: 20,
        subject: 'New',
        preheader: 'Look',
        brandName: brand.name
        // This short test email has no heading of its own.
      }).filter((p) => !p.problem.includes('no real heading'))
    ).toEqual([])
  })
})
