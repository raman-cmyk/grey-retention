// @vitest-environment node
import sharp from 'sharp'
import { beforeAll, describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import {
  applyBrandStyle,
  generateContent,
  type BrandInputs
} from './brand-values'
import { changeAllowed } from './challenger'
import { buildPopup, publishPayload } from './build'
import { compileTemplate, parseSchema } from './compile'
import { parseContent } from './content'
import { contrast } from './contrast'
import {
  popupFromAgent,
  popupFromOutput,
  type PopupFromOutput
} from './from-agent'
import {
  applySeen,
  chooseBase,
  pickable,
  safeWords,
  styleList,
  toned,
  type LibraryStyle
} from './from-apply'
import { cleanLink, pagePictures } from './from-link'
import { logoShows, picturesFromLink, readPicture } from './from-source'
import { libraryStyles } from './samples/library'
import { splitStyles } from './samples/split'
import { popupSteps } from './steps'
import { fromView, inView, visitorContent } from './visitors'

/** POP-FROM-001: a popup from a link or a picture. */

const brand = (extra: Partial<BrandInputs> = {}): BrandInputs => ({
  brandName: 'Field & Co',
  domain: 'shop.example.com',
  logo: 'https://shop.example.com/logo.png',
  colors: ['#0b7a3b'],
  fonts: [],
  photos: [
    {
      url: 'https://shop.example.com/photo.jpg',
      kind: 'lifestyle',
      source: 'site',
      check: null
    } as unknown as BrandInputs['photos'][number]
  ],
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    }
  ],
  maxDiscountPercent: 20,
  lists: [],
  privacyUrl: 'https://shop.example.com/privacy',
  ...extra
})
const library: LibraryStyle[] = [...splitStyles, ...libraryStyles].map((s) => ({
  template: s,
  version: {
    version: 1,
    compiled: compileTemplate({
      html: s.html,
      css: s.css,
      schema: parseSchema(s.schema)
    }).compiled
  }
}))
const gallery = pickable(library)
const seen = (extra: Partial<PopupFromOutput> = {}): PopupFromOutput => ({
  popup: true,
  picture: 1,
  first: 'email',
  style: 0,
  photo: 'right',
  align: 'left',
  corners: 'square',
  button: 'square',
  outline: false,
  headline: 'large',
  caps: true,
  tone: 'dark',
  words: {
    heading: 'Unlock',
    body: 'New drops and quiet mornings, first in your inbox.',
    button: 'Let me in',
    dismiss: 'Maybe later'
  },
  questions: [],
  ...extra
})
function make(s: PopupFromOutput, inputs = brand()) {
  const { style, plain } = chooseBase(gallery, s)!
  const { compiled } = style.version
  const generated = generateContent(compiled, inputs, {
    askFirst: s.first === 'questions',
    codeChoice: 'best'
  }).content
  const { content, problems } = parseContent(
    applySeen(generated, compiled, s, { plain, brandColors: inputs.colors })
  )
  expect(problems).toEqual([])
  return { compiled, content, style, plain, generated }
}
const html = (m: ReturnType<typeof make>) =>
  buildPopup(m.compiled, m.content, { brandName: 'Field & Co', mode: 'live' })

describe('the style it builds on', () => {
  it('uses the named style only when it is of the kind in the picture', () => {
    const list = styleList(gallery)
    const game = list.findIndex((s) => s.kind === 'game') + 1
    expect(chooseBase(gallery, { first: 'game', style: game })).toEqual({
      style: gallery[game - 1],
      plain: false
    })
    const wrong = chooseBase(gallery, { first: 'email', style: game })!
    expect(wrong.plain).toBe(true)
    expect(wrong.style.version.compiled.interaction.kind).not.toBe('reveal')
    expect(wrong.style.version.compiled.mystery).toBeUndefined()
    expect(chooseBase(gallery, { first: 'game', style: 0 })!.style).toBe(
      gallery.find((s) => s.version.compiled.interaction.kind === 'reveal')
    )
    expect(chooseBase([], { first: 'email', style: 1 })).toBeNull()
  })
  it('offers only styles in the split layout', () => {
    const old = {
      ...gallery[0]!,
      version: {
        version: 1,
        compiled: { ...gallery[0]!.version.compiled, layout: undefined }
      }
    }
    expect(pickable([old, gallery[1]!])).toEqual([gallery[1]])
  })
})

describe('the popup it makes', () => {
  it('opens on the email with the new words and the brand’s own offer', () => {
    const m = make(seen())
    expect(popupSteps(m.compiled, m.content)).toEqual([
      'signup',
      'phone',
      'success'
    ])
    const { markup, styles } = html(m)
    expect(markup).not.toContain('data-gros-section="hook"')
    expect(markup).toMatch(
      /id="gros-title"><span class="gros-lead">Unlock<\/span> <span class="gros-accent">10% OFF/
    )
    expect(markup).toContain('data-photo="right"')
    expect(markup).toContain('Maybe later')
    expect(styles).toContain('row-reverse')
    expect(m.content.values.consentText).toBe(m.generated.values.consentText)
    expect(m.content.offer).toEqual(m.generated.offer)
    expect(m.content.values.logo).toBe('https://shop.example.com/logo.png')
  })
  it('greets a visitor who came back on that first page', () => {
    const m = make(seen())
    expect(
      visitorContent(m.content, 'returning').values.signupHeading
    ).toContain('Still thinking')
    expect(
      publishPayload(m.compiled, m.content, 'Field & Co').versions
    ).toHaveProperty('returning')
  })
  it('gives a visitor who came back a headline of their own', () => {
    const { content } = make(seen())
    const view = inView(content, 'returning')
    expect(view.values.signupHeading).toContain('Still thinking')
    const next = fromView(content, 'returning', {
      ...view,
      values: { ...view.values, signupHeading: 'Hi again' }
    })
    expect(next.values.signupHeading).toBe('Unlock')
    expect(next.visitors?.headings).toEqual({ returning: 'Hi again' })
    expect(visitorContent(next, 'returning').values.signupHeading).toBe(
      'Hi again'
    )
  })
  it('keeps its first page through a reset to brand style', () => {
    const m = make(seen())
    const reset = applyBrandStyle(m.content, {
      ...m.generated,
      questions: []
    })
    expect(reset.values.signupHeading).toBe('Unlock')
    expect(reset.look).toEqual(m.content.look)
  })
  it('is never tested on words it does not show', () => {
    const { content } = make(seen())
    const none = new Set<string>()
    expect(
      changeAllowed('headline', { values: { heading: 'Hello' } }, content, none)
    ).toBe(false)
    expect(
      changeAllowed(
        'headline',
        { values: { signupHeading: 'Hello' } },
        content,
        none
      )
    ).toBe(true)
  })
  it('leaves out styles that hide the offer', () => {
    expect(library.some((s) => s.version.compiled.mystery)).toBe(true)
    expect(gallery.some((s) => s.version.compiled.mystery)).toBe(false)
  })
  it('keeps the offer page, games and questions working', () => {
    const offer = make(seen({ first: 'offer' }))
    expect(popupSteps(offer.compiled, offer.content)[0]).toBe('hook')
    expect(offer.content.values.nextLabel).toBe('Let me in')
    const game = make(seen({ first: 'game' }))
    expect(popupSteps(game.compiled, game.content)[0]).toBe('game')
    expect(html(game).markup).toContain('data-gros-card')
    const ask = make(
      seen({
        first: 'questions',
        questions: [
          { text: 'Who do you shop for?', options: ['Me', 'A friend'] },
          { text: 'Do you want 40% off?', options: ['Yes', 'No'] }
        ]
      })
    )
    expect(ask.content.questions).toEqual([
      { text: 'Who do you shop for?', options: ['Me', 'A friend'] }
    ])
    expect(popupSteps(ask.compiled, ask.content)[0]).toBe('ask')
  })
  it('leaves the photo out for good when the picture has none', () => {
    const m = make(seen({ photo: 'none' }))
    expect(m.content.values.image).toBe('')
    expect(m.content.sources.image).toBe('owner')
    expect(html(m).markup).not.toContain('gros-media')
  })
  it('never lets the picture’s promises in', () => {
    const m = make(
      seen({
        words: {
          heading: 'Get 40% off today',
          body: 'Free gift worth $50 <b>now</b>',
          button: 'Save 40%',
          dismiss: 'See https://evil.example'
        }
      })
    )
    const { markup } = html(m)
    expect(markup).not.toMatch(/40%|\$50|evil|Free gift/)
    expect(safeWords('Get your discount', false)).toBeNull()
    expect(safeWords('Get your discount', true)).toBe('Get your discount')
    for (const claim of [
      'Half off your first order',
      'Two for one on everything',
      'Get twenty off',
      'Complimentary shipping',
      'Shipping is on us',
      'Enjoy cashback',
      'Our biggest sale',
      'Save 20 on your first order',
      'Join before midnight, 24 hours left'
    ])
      expect(safeWords(claim, true), claim).toBeNull()
    expect(safeWords('Show off your garden', false)).toBeTruthy()
    expect(safeWords('A gift', false, 'quiz')).toBe('A gift')
    expect(safeWords('18 to 24', false, 'quiz')).toBe('18 to 24')
  })
  it('says nothing of an offer when the brand gives none', () => {
    const m = make(
      seen({ words: { ...seen().words, heading: 'Your reward is waiting' } }),
      brand({ codes: [] })
    )
    expect(html(m).markup).not.toContain('is waiting')
  })
  it('leaves every other popup exactly as it was', () => {
    const { content } = generateContent(
      gallery[2]!.version.compiled,
      brand(),
      {}
    )
    const { markup, styles } = buildPopup(
      gallery[2]!.version.compiled,
      content,
      {
        brandName: 'Field & Co',
        mode: 'live'
      }
    )
    expect(markup).not.toContain('data-photo')
    expect(styles).not.toContain('data-shape')
  })
  it('drops a look that is not one of the choices', () => {
    const m = make(seen())
    expect(
      parseContent({
        ...m.content,
        look: { ...m.content.look, photo: '"><script>' }
      }).content.look
    ).toBeUndefined()
  })
})

describe('colours', () => {
  it.each(['#0b7a3b', '#ffd400', '#111111', '#f4b6c2', '#2457ff'])(
    'reads in every tone with %s',
    (primary) => {
      const base = {
        primary,
        onPrimary: contrast(primary, '#ffffff') >= 4.5 ? '#ffffff' : '#111111',
        surface: '#ffffff',
        text: '#1c1c1c',
        muted: '#5c5c5c'
      }
      for (const tone of ['light', 'dark', 'brand'] as const) {
        const c = toned(base, tone, [primary])
        expect(contrast(c.text, c.surface)).toBeGreaterThanOrEqual(4)
        expect(contrast(c.onPrimary, c.primary)).toBeGreaterThanOrEqual(4)
      }
    }
  )
})

describe('the answer’s shape', () => {
  it('sends the same fields it checks', () => {
    const sent = popupFromAgent.schema.definition as {
      required: string[]
      properties: object
    }
    expect(Object.keys(popupFromOutput.shape).sort()).toEqual(
      [...sent.required].sort()
    )
    expect(Object.keys(sent.properties).sort()).toEqual(
      [...sent.required].sort()
    )
  })
})

describe('links', () => {
  it('takes web links only', () => {
    expect(cleanLink('brand.com/a')).toBe('https://brand.com/a')
    expect(cleanLink('http://brand.com')).toBe('https://brand.com/')
    for (const bad of [
      '',
      'hello',
      'javascript:alert(1)',
      'file:///etc/passwd',
      'https://u:p@brand.com',
      'a b.com'
    ])
      expect(cleanLink(bad)).toBeNull()
  })
  it('reads the pictures a page names', () => {
    expect(
      pagePictures(
        `<meta property="og:image" content="/a.png?x=1&amp;y=2"><meta content='https://cdn.example.com/b.jpg' name='twitter:image'>
         <meta property="og:image" content="javascript:alert(1)"><meta property="og:title" content="https://x.example.com/c.png">`,
        'https://design.example.com/shot'
      )
    ).toEqual([
      'https://design.example.com/a.png?x=1&y=2',
      'https://cdn.example.com/b.jpg'
    ])
  })
})

describe('pictures', () => {
  let png: Uint8Array
  let tiny: Uint8Array
  const blank = (width: number, height: number, background: string) =>
    sharp({ create: { width, height, channels: 4, background } })
      .png()
      .toBuffer()
      .then((b) => new Uint8Array(b))
  beforeAll(async () => {
    png = await blank(2000, 1200, '#336699')
    tiny = await blank(20, 20, '#336699')
  })
  const serve = (pages: Record<string, Uint8Array | string>): ImageFetcher => ({
    fetch: async (url) => {
      const body = pages[url]
      return body === undefined
        ? { ok: false, failure: 'broken' }
        : {
            ok: true,
            bytes:
              typeof body === 'string' ? new TextEncoder().encode(body) : body,
            url
          }
    }
  })
  it('draws a picture again, smaller, as JPEG', async () => {
    const image = await readPicture(png)
    expect(image?.mediaType).toBe('image/jpeg')
    const { width, format } = await sharp(
      Buffer.from(image!.base64, 'base64')
    ).metadata()
    expect({ width, format }).toEqual({ width: 1400, format: 'jpeg' })
    expect(await readPicture(tiny)).toBeNull()
    expect(
      await readPicture(new TextEncoder().encode('<svg onload="x()"/>'))
    ).toBeNull()
  })
  it('opens a picture link, or the pictures its page names', async () => {
    const all = serve({
      'https://design.example.com/p.png': png,
      'https://design.example.com/shot':
        '<meta property="og:image" content="/p.png"><meta name="twitter:image" content="/gone.png">',
      'https://shop.example.com/': '<h1>Shop</h1>'
    })
    const f = { page: all, picture: all }
    const direct = await picturesFromLink('design.example.com/p.png', f)
    expect(direct).toMatchObject({ ok: true })
    const page = await picturesFromLink('https://design.example.com/shot', f)
    expect(page.ok && page.images.length).toBe(1)
    expect(await picturesFromLink('https://shop.example.com', f)).toEqual({
      ok: false,
      why: 'empty'
    })
    expect(await picturesFromLink('https://gone.example.com', f)).toEqual({
      ok: false,
      why: 'closed'
    })
    expect(await picturesFromLink('nope', f)).toEqual({
      ok: false,
      why: 'link'
    })
  })
  it('never opens a private address', async () => {
    for (const url of [
      'https://127.0.0.1/',
      'https://169.254.169.254/latest',
      'https://10.0.0.8/x.png'
    ])
      expect(await picturesFromLink(url)).toEqual({ ok: false, why: 'closed' })
  })
  it('sees when a dark logo would vanish on a dark popup', async () => {
    const f = serve({
      'https://shop.example.com/dark.png': await blank(200, 60, '#111111'),
      'https://shop.example.com/white.png': await blank(200, 60, '#ffffff')
    })
    const on = (logo: string, surface: string) =>
      logoShows(`https://shop.example.com/${logo}`, surface, f)
    expect(await on('dark.png', '#161616')).toBe(false)
    expect(await on('white.png', '#161616')).toBe(true)
    expect(await on('dark.png', '#ffffff')).toBe(true)
    expect(await on('gone.png', '#161616')).toBe(true)
  })
})
