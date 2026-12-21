// @vitest-environment node
import { expect, it } from 'vitest'
import { compileV9Email } from './compile'

const hero = 'https://brand.example/hero.png'
const opts = {
  canvasWidth: 600,
  brand: {
    name: 'Brand',
    site: 'https://brand.example',
    font: 'Georgia',
    background: '#fff9ee',
    ink: '#261613',
    accent: '#997321',
    dark: '#261613'
  },
  links: new Set(['https://brand.example/p']),
  assetUrls: new Set([hero]),
  bakes: new Map([['glow', 'https://brand.example/glow.png']]),
  snippets: ['{{ first_name|default:"friend" }}']
}
const build = (html: string) => ({
  subject: 'A halo of gold',
  preview: 'See what is inside.',
  sections: [{ ordinal: 1, purpose: 'Hero', html }],
  bakes: [
    {
      id: 'glow',
      width_px: 600,
      height_px: 200,
      transparent: true,
      html: '<div></div>'
    }
  ],
  limitations: []
})
it('compiles the measured canvas with approved bakes, Outlook fallbacks and exact snippets', () => {
  const html = `<h1 data-node="s1-head" style="mso-line-height-rule:exactly">Hi {{ first_name|default:"friend" }}</h1>
<table role="presentation"><tr><td style="background-image:linear-gradient(#fff9ee,#997321),url('${hero}')">
<!--[if mso]><v:rect xmlns:v="urn:schemas-microsoft-com:vml" filled="true"><v:fill type="frame" src="${hero}"/></v:rect><![endif]-->
<a href="https://brand.example/p"><img src="bake:glow" alt="Balm" width="600" height="200"></a></td></tr></table>`
  const preview = compileV9Email(build(html), opts)
  expect(preview).toContain('width="600"')
  expect(preview).toContain('linear-gradient')
  expect(preview).toContain('<v:fill type="frame"')
  expect(preview).toContain('https://brand.example/glow.png')
  expect(preview).toContain('{{ first_name|default:"friend" }}')
  expect(preview).toContain('data-node="s1-head"')
  expect(preview).not.toContain('replica-column')
  expect(
    compileV9Email(build(html), { ...opts, forDelivery: true })
  ).not.toContain('data-node')
})

it('rejects unsupported asset locations in CSS or Outlook comments and unknown template expressions', () => {
  for (const html of [
    '<div style="background-image:url(https://unknown.example/image.png)">Buy</div>',
    '<div style="background-image:image-set(\'https://unknown.example/image.png\' 1x)">Buy</div>',
    '<div style="background-image:u/**/rl(https://unknown.example/image.png)">Buy</div>',
    '<!--[if mso]><v:rect onclick="alert(1)"></v:rect><![endif]-->',
    '<p>{{ someone.private_value }}</p>'
  ])
    expect(() => compileV9Email(build(html), opts)).toThrow()
})

it('keeps product bindings for inspection and strips them from delivery HTML', () => {
  const html = `<a data-product="balm" href="https://brand.example/p"><span data-product-price="balm">$29.00</span></a>
  <!--[if mso]><v:roundrect data-product="balm" href="https://brand.example/p">Shop the balm</v:roundrect><![endif]-->`
  expect(compileV9Email(build(html), opts)).toContain(
    'data-product-price="balm"'
  )
  const delivery = compileV9Email(build(html), { ...opts, forDelivery: true })
  expect(delivery).not.toContain('data-product')
  expect(delivery).toContain('href="https://brand.example/p"')
  expect(delivery).toContain('Shop the balm')
})
