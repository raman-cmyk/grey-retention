import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import { compileTemplate } from './compile'
import { parseContent } from './content'
import { nineCardHtml, nineCardCss } from './samples/nine-card'
import { askFirstHtml, askFirstCss } from './samples/ask-first'
import {
  brandCss,
  formCreateBody,
  formJobBody,
  formUpdateBody,
  klaviyoFormDefinition,
  klaviyoHtml,
  type FormSource
} from './klaviyo-form'
import { formBodyOk } from '@/lib/providers/klaviyo/client'

const plainHtml =
  '<div class="w"><h1 class="t">Hi</h1><p class="b">Join</p><img src="https://x.example/p.png" alt=""><a href="https://x.example/p">Policy</a></div>'
const plainCss = '.w { color: #112233; } .t { color: #ffffff; }'

function source(
  html: string,
  css: string,
  extra: Record<string, unknown> = {}
): FormSource {
  const { compiled } = compileTemplate({
    html,
    css,
    schema: {
      colors: [{ literal: '#112233', slot: 'primary' }],
      texts: [],
      nextClass: null
    }
  })
  const { content } = parseContent({
    values: {
      primary: '#0b7a3b',
      onPrimary: '#ffffff',
      surface: '#faf7f2',
      text: '#1c1c1c',
      muted: '#555555',
      heading: 'Welcome <3',
      body: 'Join us',
      emailLabel: 'Email address',
      submitLabel: 'Sign me up',
      consentText: 'You agree to emails.',
      privacyUrl: 'https://shop.example.com/privacy',
      privacyLabel: 'Privacy policy',
      successHeading: 'Thanks',
      successBody: 'Here is your code',
      teaserLabel: 'Get 10% off'
    },
    list: { id: 'LIST1', name: 'Newsletter', optIn: 'single' },
    display: {
      delaySeconds: 7,
      devices: 'mobile',
      include: ['/collections/*'],
      exclude: ['/cart'],
      dismissDays: 3,
      submitDays: 30,
      teaser: true
    },
    origins: ['https://shop.example.com'],
    offer: { mode: 'none' },
    sms: { enabled: false },
    questions: [],
    // The owner chose "Shown on screen" (unset means sent by email).
    success: { showCode: true },
    ...extra
  })
  return {
    name: 'Spring offer',
    brandName: 'Maison Verte',
    template: compiled,
    content,
    reward: { code: 'WELCOME10', label: '10% off' }
  }
}

describe('klaviyoHtml keeps the design inside Klaviyo’s custom HTML rules', () => {
  it('drops scripts, styles, inputs, SVG, data- and event attributes, keeps the rest', () => {
    const { html, dropped } = klaviyoHtml(
      '<div class="a" data-gros-card="1" tabindex="-1" onclick="x()"><script>alert(1)</script><style>.a{}</style><svg><path d=""/></svg><input type="text"><button>no</button><span id="s" aria-hidden="true">ok</span><a href="#g1">pick</a><a href="javascript:alert(1)">bad</a><img src="http://x/p.png" alt="p"></div>'
    )
    expect(html).toBe(
      '<div class="a"><span id="s" aria-hidden="true">ok</span><a href="#g1">pick</a><a>bad</a><img alt="p"></div>'
    )
    expect(html).not.toContain('alert')
    expect(dropped).toEqual([
      'a[href]',
      'button',
      'div[onclick]',
      'img[src]',
      'input',
      'script',
      'style',
      'svg'
    ])
  })
})

describe('klaviyoFormDefinition', () => {
  it('replaces the bundled question dots with meaningful native step labels', () => {
    const input = source(askFirstHtml, askFirstCss, {
      questions: [
        { text: 'Who are you shopping for?', options: ['Me', 'A gift'] },
        { text: 'How did you find us?', options: ['Search', 'A friend'] }
      ]
    })
    const form = klaviyoFormDefinition(input)
    const steps = form.definition.versions[0]!.steps
    expect(JSON.stringify(form.definition)).not.toContain('class=\\"af-band\\"')
    expect(steps[1]!.name).toBe('Question 1 of 2')
    expect(steps[2]!.name).toBe('Question 2 of 2')
    expect(steps[1]!.columns[0]!.rows[0]!.blocks[0]).toMatchObject({
      type: 'html_text',
      properties: {
        content: '<p>Question 1 of 2</p><h3>Who are you shopping for?</h3>'
      }
    })
    expect(input.template.html).toContain('class="af-band"')
  })

  it('preserves bundled dots outside question flows and custom layout content', () => {
    const plain = klaviyoFormDefinition(source(askFirstHtml, askFirstCss))
    const custom = klaviyoFormDefinition(
      source(
        askFirstHtml.replace('class="af-band"', 'class="af-band custom"'),
        askFirstCss,
        {
          questions: [
            { text: 'Who are you shopping for?', options: ['Me', 'A gift'] }
          ]
        }
      )
    )
    const customLayout = (form: typeof plain) =>
      form.definition.versions[0]!.steps[0]!.columns[0]!.rows[0]!.blocks.find(
        (block) => block.type === 'custom_html'
      )!
    expect(JSON.stringify(customLayout(plain))).toContain('af-band')
    expect(JSON.stringify(customLayout(custom))).toContain('af-band custom')
  })

  it('omits the coupon and uses neutral success words when the code is hidden', () => {
    const form = klaviyoFormDefinition(
      source(plainHtml, plainCss, {
        success: { showCode: false },
        sources: { successBody: 'brand_name' }
      })
    )
    const success =
      form.definition.versions[0]!.steps.at(-1)!.columns[0]!.rows[0]!.blocks
    expect(success.map((block) => block.type)).toEqual(['html_text', 'button'])
    expect(JSON.stringify(success)).toContain('We have received your sign-up.')
    expect(JSON.stringify(form.definition)).not.toContain('WELCOME10')
    expect(JSON.stringify(success)).not.toMatch(/your code|sent|inbox/i)
  })

  it('publishes no teaser when disabled while preserving signup steps and display triggers', () => {
    const input = source(plainHtml, plainCss)
    input.content.display.teaser = false
    const form = klaviyoFormDefinition(input)
    const version = form.definition.versions[0]!
    expect(version).not.toHaveProperty('teasers')
    expect(version.steps.map((step) => step.name)).toEqual([
      'Sign up',
      'Success'
    ])
    expect(version.triggers).toContainEqual({
      type: 'delay',
      properties: { seconds: 7 }
    })
    expect(formUpdateBody('AbC123', form).data.attributes.definition).toEqual(
      form.definition
    )
  })
  it('builds a draft popup form with the design, the sign-up blocks, the reward and the rules', () => {
    const form = klaviyoFormDefinition(source(plainHtml, plainCss))
    expect(form.name).toBe('GROS popup · Spring offer')
    const v = form.definition.versions[0]!
    expect(v.status).toBe('draft')
    expect(v.type).toBe('popup')
    const steps = v.steps
    expect(steps.map((s) => s.name)).toEqual(['Sign up', 'Success'])
    const blocks = steps[0]!.columns[0]!.rows[0]!.blocks
    expect(blocks.map((b) => b.type)).toEqual([
      'html_text',
      'custom_html',
      'email',
      'html_text',
      'button'
    ])
    const custom = blocks[1] as unknown as { properties: { content: string } }
    expect(custom.properties.content).toContain('class="gros-root gros-popup"')
    expect(custom.properties.content).toContain('class="t"')
    expect(custom.properties.content).not.toContain('<script')
    const submit = blocks[4] as unknown as { action: Record<string, unknown> }
    expect(submit.action).toEqual({
      type: 'next_step',
      submit: true,
      properties: { list_id: 'LIST1' }
    })
    const success = steps[1]!.columns[0]!.rows[0]!.blocks
    expect(success[1]).toMatchObject({
      type: 'coupon',
      properties: { coupon: { type: 'static', text: 'WELCOME10' } }
    })
    // Escaped words, never raw HTML from the owner.
    expect(JSON.stringify(success[0])).toContain('Thanks')
    expect(JSON.stringify(blocks[0])).toContain('Welcome &lt;3')
    // Rules.
    expect(v.triggers).toEqual([
      { type: 'delay', properties: { seconds: 7 } },
      {
        type: 'after_close_or_submit_timeout',
        properties: { timeout_days: 3 }
      },
      { type: 'device', properties: { device: 'mobile' } },
      {
        type: 'url_patterns',
        properties: {
          allow_list: ['https://shop.example.com/collections/*'],
          deny_list: ['https://shop.example.com/cart']
        }
      }
    ])
    expect(v.teasers).toEqual([
      expect.objectContaining({
        content: expect.stringContaining('Get 10% off')
      })
    ])
    // The brand's colours reach the compiled CSS through its variables.
    const css = (v.styles as { custom_css: { css: string } }).custom_css.css
    expect(css).toContain('.gros-popup{--gp-primary:#0b7a3b')
    expect(css).toContain('var(--gp-primary, #112233)')
    expect(form.warnings.join(' ')).toContain('Native Klaviyo fields')
  })

  it('puts each question on its own step as a radio block named after the question', () => {
    const form = klaviyoFormDefinition(
      source(plainHtml, plainCss, {
        questions: [
          { text: 'Who are you shopping for?', options: ['Me', 'A gift'] },
          { text: 'How did you find us?', options: ['Search', 'A friend'] }
        ]
      })
    )
    const steps = form.definition.versions[0]!.steps
    expect(steps.map((s) => s.name)).toEqual([
      'Design',
      'Question 1 of 2',
      'Question 2 of 2',
      'Sign up',
      'Success'
    ])
    const q1 = steps[1]!.columns[0]!.rows[0]!.blocks[1]
    expect(q1).toMatchObject({
      type: 'radio_buttons',
      properties: {
        property_name: 'Who are you shopping for?',
        required: true,
        options: [
          { label: 'Me', value: 'Me' },
          { label: 'A gift', value: 'A gift' }
        ]
      }
    })
    // Only the last button submits.
    const submits = steps.flatMap((s) =>
      s.columns[0]!.rows[0]!.blocks.filter(
        (b) => b.type === 'button' && (b.action as { submit?: boolean })?.submit
      )
    )
    expect(submits).toHaveLength(1)
  })

  it('warns that the card game cannot run in Klaviyo and keeps its layout', () => {
    const form = klaviyoFormDefinition(source(nineCardHtml, nineCardCss))
    expect(form.warnings.join(' ')).toContain('no JavaScript')
    const steps = form.definition.versions[0]!.steps
    expect(steps[0]!.name).toBe('Design')
    const custom = steps[0]!.columns[0]!.rows[0]!.blocks[1] as unknown as {
      properties: { content: string }
    }
    expect(custom.properties.content).toContain('mc-card')
    expect(custom.properties.content).not.toMatch(/data-gros|tabindex|<button/)
  })

  it('adds the phone field and SMS consent only when SMS is on', () => {
    const off = klaviyoFormDefinition(source(plainHtml, plainCss))
    const on = klaviyoFormDefinition(
      source(plainHtml, plainCss, {
        sms: { enabled: true },
        values: {
          primary: '#0b7a3b',
          heading: 'Hi',
          body: 'Join',
          smsConsentText: 'Texts too.'
        }
      })
    )
    const types = (f: typeof on) =>
      f.definition.versions[0]!.steps[0]!.columns[0]!.rows[0]!.blocks.map(
        (b) => b.type
      )
    expect(types(off)).not.toContain('phone_number')
    expect(types(on)).toContain('phone_number')
    expect(types(on)).toContain('promotional_sms_checkbox')
  })
})

describe('the request bodies pass the client’s form check', () => {
  const form = klaviyoFormDefinition(source(plainHtml, plainCss))
  it('create is a draft, update carries the id, jobs name the form', () => {
    expect(formBodyOk(formCreateBody(form))).toBe(true)
    expect(formCreateBody(form).data.attributes.status).toBe('draft')
    expect(formBodyOk(formUpdateBody('AbC123', form))).toBe(true)
    expect(formUpdateBody('AbC123', form).data.id).toBe('AbC123')
    expect(formBodyOk(formJobBody('form-publish-job', 'AbC123'))).toBe(true)
    expect(
      formJobBody('form-unpublish-job', 'AbC123').data.relationships.form.data
        .id
    ).toBe('AbC123')
  })
  it('refuses a live status or a foreign type', () => {
    const live = formCreateBody(form)
    ;(live.data.attributes as { status: string }).status = 'live'
    expect(formBodyOk(live)).toBe(false)
    expect(formBodyOk({ data: { type: 'campaign' } })).toBe(false)
    expect(formBodyOk(null)).toBe(false)
  })
  it('brandCss sets only the colours the brand has', () => {
    expect(brandCss({ primary: '#111111', bodyFont: 'Inter' } as never)).toBe(
      '.gros-popup{--gp-primary:#111111;font-family:"Inter", system-ui, sans-serif;}'
    )
  })
})
