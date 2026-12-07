import { describe, expect, it } from 'vitest'
import { compileTemplate, parseSchema, suggestSchema } from './compile'
import { compileCss, scopeSelector } from './css'
import { hasErrors } from './issues'
import { nineCardCss, nineCardHtml } from './samples/nine-card'

const errors = (html: string, css = '') =>
  compileTemplate({ html, css })
    .issues.filter((i) => i.severity === 'error')
    .map((i) => i.message)

describe('the nine-card example', () => {
  const first = compileTemplate({ html: nineCardHtml, css: nineCardCss })
  const schema = suggestSchema(first.compiled)
  const { compiled, issues } = compileTemplate({
    html: nineCardHtml,
    css: nineCardCss,
    schema
  })

  it('compiles without errors into the reviewed 9-card, 3-pick game', () => {
    expect(hasErrors(issues)).toBe(false)
    expect(compiled.interaction).toEqual({
      kind: 'reveal',
      picks: 3,
      cards: 9,
      nextClass: 'mc-next'
    })
    expect(compiled.html.match(/data-gros-card="/g)).toHaveLength(9)
    expect(compiled.html.match(/data-gros-step="/g)).toHaveLength(27)
  })

  it('suggests the brand mapping an admin would pick', () => {
    expect(schema.colors).toContainEqual({
      literal: '#0b7a3b',
      slot: 'primary'
    })
    expect(schema.colors).toContainEqual({
      literal: '#ffffff',
      slot: 'onPrimary'
    })
    expect(schema.texts).toEqual(
      expect.arrayContaining([
        { className: 'mc-pct', slot: 'offerValue' },
        { className: 'mc-off', slot: 'offerSuffix' }
      ])
    )
    expect(schema.nextClass).toBe('mc-next')
  })

  it('binds every card to the one offer, so all cards say the same reward', () => {
    expect(compiled.html.match(/\{\{gros:offerValue\}\}/g)).toHaveLength(9)
    expect(compiled.html).not.toContain('10%')
    expect(compiled.boundSlots).toEqual(['offerValue', 'offerSuffix'])
  })

  it('keeps the hash game inside the popup: no page links, prefixed ids, :target as a class', () => {
    expect(compiled.html).not.toMatch(/href=/)
    expect(compiled.html).toContain('id="t-g9c1s1"')
    expect(compiled.html).not.toMatch(/id="g9c/)
    expect(compiled.css).not.toContain(':target')
    expect(compiled.css).toContain('.mc-t.gros-on')
  })

  it('scopes every rule to the popup and maps the colours to brand variables', () => {
    for (const line of compiled.css.split('\n')) {
      if (/^(@property|@keyframes)/.test(line)) continue
      expect(line).toMatch(/^\.gros-root/)
    }
    expect(compiled.css).toContain('var(--gp-primary, #0b7a3b)')
    expect(compiled.css).toContain(
      'color-mix(in srgb, var(--gp-primary) 35%, transparent)'
    )
    // The card flip and the reveal latch survive as written.
    expect(compiled.css).toContain('@property --mc-f')
    expect(compiled.css).toContain('transition: --mc-f 0s 99999s')
  })
})

describe('unsafe markup', () => {
  it.each([
    ['<div><script>alert(1)</script></div>', /Scripts are not supported/],
    ['<div onclick="x()">x</div>', /Event handlers/],
    ['<img src="https://a.example.com/x.png" onerror="x()">', /Event handlers/],
    ['<a href="javascript:alert(1)">x</a>', /blocked address/],
    ['<a href="data:text/html,x">x</a>', /blocked address/],
    ['<form action="https://evil.example.com"></form>', /<form>/],
    ['<input name="email">', /not/],
    ['<iframe src="https://evil.example.com"></iframe>', /<iframe>/],
    ['<object data="x"></object>', /not/],
    ['<embed src="x">', /not/],
    ['<base href="https://evil.example.com/">', /not/],
    ['<meta http-equiv="refresh" content="0;url=https://evil">', /not/],
    ['<p style="background:url(javascript:alert(1))">x</p>', /could run code/]
  ])('%s is refused', (html, message) => {
    const found = errors(html)
    expect(found.length).toBeGreaterThan(0)
    expect(found.join(' ')).toMatch(message)
  })

  it('never lets a script or handler through to the compiled markup', () => {
    const { compiled } = compileTemplate({
      html: '<div onmouseover="x()"><svg onload="x()"><script>x()</script></svg><a href="https://evil.example.com">go</a><img src="javascript:alert(1)"><img src="http://plain.example.com/a.png"></div>',
      css: ''
    })
    expect(compiled.html).not.toMatch(
      /<script|onload|onmouseover|href=|javascript|http:/i
    )
    expect(compiled.html).toContain('<span>go</span>')
  })

  it('moves a <style> element into the CSS and scopes it', () => {
    const { compiled, issues } = compileTemplate({
      html: '<div class="a">x</div><style>.a{color:red}</style>',
      css: ''
    })
    expect(compiled.html).not.toContain('<style')
    expect(compiled.css).toContain('.gros-root .a { color: red }')
    expect(issues.map((i) => i.message).join(' ')).toMatch(/moved into the CSS/)
  })
})

describe('unsafe CSS', () => {
  const run = (css: string) => {
    const issues: Parameters<typeof compileCss>[2] = []
    const out = compileCss(css, new Map(), issues)
    return { css: out.css, issues: issues.map((i) => i.message).join(' | ') }
  }

  it.each([
    ['@import url(https://evil.example.com/x.css);', /@import/],
    ['.a{width:expression(alert(1))}', /could run code/],
    ['.a{behavior:url(x.htc)}', /could run code/],
    ['.a{background:url(javascript:alert(1))}', /could run code/],
    ['.a{-moz-binding:url(x.xml#b)}', /could run code/]
  ])('%s is refused', (css, message) => {
    const { css: out, issues } = run(css)
    expect(issues).toMatch(message)
    expect(out).not.toMatch(/expression|javascript|htc|binding|@import/)
  })

  it('cannot break out of the style element', () => {
    const { css } = run('.a{content:"</style><script>alert(1)</script>"}')
    expect(css).not.toMatch(/<\/style|<script/i)
  })

  it('keeps https backgrounds, :has() and @property', () => {
    const { css } = run(
      '.b{background:url("https://cdn.example.com/a.png")} .d:has(.e){color:blue} @property --x{syntax:"<number>";inherits:false;initial-value:0}'
    )
    expect(css).toContain('url("https://cdn.example.com/a.png")')
    expect(css).toContain('.gros-root .d:has(.e)')
    expect(css).toContain('@property --x')
  })
})

describe('selector scoping', () => {
  it.each([
    ['html,body', '.gros-root'],
    [':root', '.gros-root'],
    ['html body .x', '.gros-root .x'],
    ['body > .y', '.gros-root > .y'],
    ['body.dark .z', '.gros-root.dark .z'],
    ['.a:target .b', '.gros-root .a.gros-on .b'],
    ['.gros-root-x', '.gros-root .gros-root-x'],
    ['.a, .b', '.gros-root .a, .gros-root .b']
  ])('%s becomes %s', (input, output) => {
    expect(scopeSelector(input, [])).toBe(output)
  })
})

describe('schemas', () => {
  it('drops unknown slots and malformed entries', () => {
    expect(
      parseSchema({
        colors: [
          { literal: '#0B7A3B', slot: 'primary' },
          { literal: 'red', slot: 'nope' }
        ],
        texts: [
          { className: 'mc-pct', slot: 'offerValue' },
          { className: 'bad class', slot: 'heading' }
        ],
        nextClass: 'mc-next'
      })
    ).toEqual({
      colors: [{ literal: '#0b7a3b', slot: 'primary' }],
      texts: [{ className: 'mc-pct', slot: 'offerValue' }],
      nextClass: 'mc-next'
    })
    expect(parseSchema('nonsense')).toEqual({
      colors: [],
      texts: [],
      nextClass: null
    })
  })
})
