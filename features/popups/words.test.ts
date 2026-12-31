import { describe, expect, it } from 'vitest'
import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup } from './build'
import { compileTemplate, parseSchema, suggestSchema } from './compile'
import { parseContent, type PopupContent } from './content'
import { askFirstCss, askFirstHtml } from './samples/ask-first'
import { libraryStyles } from './samples/library'
import { nineCardCss, nineCardHtml } from './samples/nine-card'
import { textSlots, type TextSlot } from './slots'
import { popupSteps } from './steps'
import { pageWords } from './words'

/** POP-EDIT-001: every field of the Words part changes what shoppers see. */

const brand: BrandInputs = {
  brandName: 'Field & Co',
  domain: 'shop.example.com',
  logo: null,
  colors: ['#0b7a3b'],
  fonts: [],
  photos: [],
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    }
  ],
  maxDiscountPercent: 20,
  lists: [],
  privacyUrl: 'https://shop.example.com/privacy'
}
const plain = (html: string, css: string) => {
  const first = compileTemplate({ html, css })
  return compileTemplate({ html, css, schema: suggestSchema(first.compiled) })
    .compiled
}
const styles = [
  ...libraryStyles.map((s) => ({
    name: s.slug,
    asks: s.category === 'Questions',
    compiled: compileTemplate({
      html: s.html,
      css: s.css,
      schema: parseSchema(s.schema)
    }).compiled
  })),
  {
    name: 'nine cards',
    asks: false,
    compiled: plain(nineCardHtml, nineCardCss)
  },
  { name: 'ask first', asks: true, compiled: plain(askFirstHtml, askFirstCss) },
  {
    name: 'own headline and text',
    asks: false,
    compiled: plain('<h2>Hello</h2><p>Join us</p>', '')
  }
]
const elsewhere = [
  'consentText',
  'smsConsentText',
  'privacyLabel',
  'offerValue',
  'offerSuffix'
]
const questions = [
  { text: 'Who is it for?', options: ['Me', 'A gift'] },
  { text: 'What do you like?', options: ['Tea', 'Coffee'] }
]
const variants = (asks: boolean) => [
  { offer: true, questions: asks ? questions : [] },
  { offer: false, questions: asks ? questions.slice(0, 1) : [] },
  { offer: true, questions },
  // A popup made from a picture can open on the email field (POP-FROM-001).
  { offer: true, questions: [], opens: true }
]
const draw = (
  compiled: (typeof styles)[number]['compiled'],
  content: PopupContent
) => {
  const page = document.createElement('div')
  page.innerHTML = buildPopup(compiled, content, {
    brandName: 'Field & Co',
    mode: 'live'
  }).markup
  return page
}

describe.each(styles)('the words of $name', ({ compiled, asks }) => {
  it.each(variants(asks))(
    'lists each page’s words in the popup’s own order (offer: $offer)',
    (variant) => {
      const { content } = generateContent(
        compiled,
        variant.offer ? brand : { ...brand, codes: [] }
      )
      content.questions = variant.questions
      if ('opens' in variant && compiled.layout === 'split')
        content.look = {
          photo: 'left',
          align: 'center',
          headline: 'normal',
          caps: false,
          button: 'soft',
          opensOnEmail: true,
          plain: false
        }
      const marked = structuredClone(content)
      for (const slot of textSlots) {
        marked.values[slot] = `zq-${slot}-zq`
        marked.sources[slot] = 'owner'
      }
      const page = draw(compiled, marked)
      const split = compiled.layout === 'split'
      for (const step of popupSteps(compiled, marked)) {
        const section = page.querySelector(`[data-gros-section="${step}"]`)!
        const drawn = [
          section.outerHTML,
          // Other styles close every page but the last with one link.
          ...(!split && step !== 'success'
            ? [page.querySelector('.gros-dismiss-text')!.outerHTML]
            : [])
        ].join('')
        const found = [
          ...new Set(
            [...drawn.matchAll(/zq-([A-Za-z]+)-zq/g)].map((m) => m[1]!)
          )
        ].filter(
          (slot) =>
            !elsewhere.includes(slot) &&
            (slot !== 'askBackLabel' || variant.questions.length > 1)
        )
        expect(
          pageWords(compiled, marked, 'Field & Co', step).map((w) => w.slot),
          step
        ).toEqual(found)
      }
    }
  )

  it('shows in each field what the popup says', () => {
    const { content } = generateContent(compiled, brand, { askFirst: asks })
    const page = draw(compiled, content)
    for (const step of popupSteps(compiled, content)) {
      const section = page.querySelector(`[data-gros-section="${step}"]`)!
      const text =
        `${section.textContent} ${page.querySelector('.gros-dismiss-text')?.textContent ?? ''} ${section.querySelector('#gros-email')?.getAttribute('placeholder') ?? ''}`
          .replace(/\s+/g, ' ')
          .replace(/% OFF/g, '% off')
      for (const word of pageWords(compiled, content, 'Field & Co', step))
        expect(text, `${step} ${word.slot}`).toContain(word.shown ?? word.value)
    }
  })
})

describe('the words that differ from the field', () => {
  const offer = styles.find((s) => s.name === 'mystery-offer')!.compiled
  const word = (content: PopupContent, page: 'signup', slot: TextSlot) =>
    pageWords(offer, content, 'Field & Co', page).find((w) => w.slot === slot)!

  it('says so when a mystery offer hides the owner’s headline', () => {
    const { content } = generateContent(offer, brand)
    expect(word(content, 'signup', 'signupHeading').value).toBe(
      'Unlock your mystery offer'
    )
    content.values.signupHeading = 'You get 10% off'
    content.sources.signupHeading = 'owner'
    expect(word(content, 'signup', 'signupHeading')).toMatchObject({
      value: 'You get 10% off',
      shown: 'Unlock your mystery offer'
    })
  })

  it('keeps a text the owner emptied empty, ready for a new one', () => {
    const { content } = generateContent(offer, brand)
    content.values.signupBody = ''
    content.sources.signupBody = 'owner'
    expect(word(content, 'signup', 'signupBody').value).toBe('')
  })

  it('has a text for the reopening button only while there is one', () => {
    const content = parseContent({}).content
    const words = (teaser: boolean) =>
      pageWords(
        offer,
        { ...content, display: { ...content.display, teaser } },
        'Field & Co',
        'teaser'
      ).map((w) => w.slot)
    expect(words(true)).toEqual(['teaserLabel'])
    expect(words(false)).toEqual([])
  })
})
