import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup } from './build'
import { compileTemplate, suggestSchema } from './compile'
import { parseContent } from './content'
import { klaviyoFormDefinition } from './klaviyo-form'
import { PublishReview } from './publish-review'
import { nineCardCss, nineCardHtml } from './samples/nine-card'
import { TeaserPreview } from './teaser-preview'

// POP-FIX-102: a code that is not shown is sent by email, and brand fonts
// always fall back to a plain sans-serif instead of the browser's Times.

afterEach(cleanup)
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '')
  }
})

const template = (() => {
  const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
  return compileTemplate({
    html: nineCardHtml,
    css: nineCardCss,
    schema: suggestSchema(first.compiled)
  }).compiled
})()

const sampleStore: BrandInputs = {
  brandName: 'Sample Store',
  domain: 'store.example.com',
  logo: null,
  colors: ['#1f5130'],
  fonts: [
    {
      family: 'Sample Sans',
      roles: ['heading', 'body'],
      faces: [
        {
          family: 'Sample Sans',
          url: 'https://cdn.example.com/sample-sans.woff2',
          weight: 400,
          italic: false
        }
      ]
    }
  ],
  photos: [],
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c015',
      code: 'WELCOME15',
      percent: 15
    }
  ],
  maxDiscountPercent: 15,
  lists: []
} as unknown as BrandInputs

const emailed = () => generateContent(template, sampleStore).content

describe('code sent by email', () => {
  it('is the default for a new popup with a code offer', () => {
    expect(emailed().success).toEqual({ showCode: false })
    const plain = generateContent(template, { ...sampleStore, codes: [] })
    expect(plain.content.success).toBeUndefined()
  })

  it('tells the visitor to check their inbox, with no code on screen, and a Keep shopping button', () => {
    const { markup } = buildPopup(template, emailed(), {
      brandName: 'Sample Store',
      mode: 'live'
    })
    expect(markup).toContain('Where should we send your code?')
    expect(markup).toContain('Check your inbox')
    expect(markup).toContain('Your 15% off code is on its way.')
    expect(markup).not.toContain('gros-code-text')
    expect(markup).toContain(
      '<span class="gros-done-text">Keep shopping</span>'
    )
  })

  it('keeps the code box and the Close button when the code is shown on screen', () => {
    const content = { ...emailed(), success: { showCode: true } }
    const { markup } = buildPopup(template, content, {
      brandName: 'Sample Store',
      mode: 'live'
    })
    expect(markup).toContain('gros-code-text')
    expect(markup).not.toContain('Check your inbox')
    expect(markup).toContain('<span class="gros-done-text">Close</span>')
  })

  it('exports the same words and a Keep shopping button to Klaviyo, with no coupon block', () => {
    const form = klaviyoFormDefinition({
      name: 'Welcome',
      brandName: 'Sample Store',
      template,
      content: emailed(),
      reward: { code: 'WELCOME15', label: '15% off' }
    })
    const body = JSON.stringify(form)
    expect(body).toContain('Check your inbox')
    expect(body).toContain('Keep shopping')
    expect(body).not.toContain('"type":"coupon"')
  })

  it('warns at Review & publish that a Klaviyo welcome email must send the code, without blocking', () => {
    render(
      <PublishReview
        blockers={[]}
        warnings={[]}
        emailCode="WELCOME15"
        connected
        pending={false}
        onClose={() => {}}
        onPublish={() => {}}
      />
    )
    expect(screen.getByRole('note')).toHaveTextContent(
      'Make sure a Klaviyo welcome email sends WELCOME15'
    )
    expect(screen.getByRole('button', { name: 'Publish now' })).toBeEnabled()
  })
})

describe('preview label', () => {
  it('is returned beside the popup, never inside its design', () => {
    const built = buildPopup(template, emailed(), {
      brandName: 'Sample Store',
      mode: 'preview'
    })
    expect(built.note).toBe('Preview: nothing is sent')
    expect(built.document).not.toContain('Preview: nothing is sent')
    expect(
      buildPopup(template, emailed(), {
        brandName: 'Sample Store',
        mode: 'live'
      }).note
    ).toBeNull()
  })
})

describe('brand font fallback', () => {
  it('falls back to a sans-serif in the popup, its brand rules and the Klaviyo export', () => {
    const content = emailed()
    const { styles } = buildPopup(template, content, {
      brandName: 'Sample Store',
      mode: 'live'
    })
    expect(styles).toContain('font-family: "Sample Sans", system-ui')
    expect(styles).toContain(
      'font-family: "Sample Sans", system-ui, sans-serif !important'
    )
    // Every rule that uses the brand font (outside @font-face) has a fallback.
    const uses = styles
      .split('\n')
      .filter((line) => !line.startsWith('@font-face'))
      .join('\n')
    expect(uses).not.toMatch(/font-family: "Sample Sans"(;| !important)/)
    const form = klaviyoFormDefinition({
      name: 'Welcome',
      brandName: 'Sample Store',
      template,
      content,
      reward: null
    })
    expect(JSON.stringify(form)).toContain(
      'font-family:\\"Sample Sans\\", system-ui, sans-serif;'
    )
  })

  it('loads the brand font files for the teaser preview and falls back to sans-serif', () => {
    const content = parseContent({
      ...emailed(),
      display: { ...emailed().display, teaser: true }
    }).content
    const view = render(<TeaserPreview content={content} onOpen={() => {}} />)
    const style = view.container.querySelector('style')
    // The page's own face name (POP-FIX-106): a brand font can never
    // restyle app text that names the same family.
    expect(style?.textContent).toContain(
      '@font-face { font-family: "gros-teaser-Sample Sans"'
    )
    expect(style?.textContent).not.toContain('font-family: "Sample Sans"')
    expect(style?.textContent).toContain(
      'https://cdn.example.com/sample-sans.woff2'
    )
    const teaser = screen.getByRole('button', {
      name: content.values.teaserLabel
    }).parentElement!
    expect(teaser.style.fontFamily).toContain('gros-teaser-Sample Sans')
    expect(teaser.style.fontFamily).toContain('system-ui')
    expect(teaser.style.fontFamily).toContain('sans-serif')
  })
})
