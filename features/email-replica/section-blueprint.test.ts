// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { referenceSectionBlueprint } from './section-blueprint'
import { sectionFidelityIssues } from './section-fidelity'

describe('reference section layout evidence', () => {
  it('keeps columns, image proportions, spacing, typography and CTA positions without source identity', () => {
    const html = `<tr><td style="padding:36px 24px;background-color:#182f21"><h2 style="font-family:Private Brand;font-size:36px;line-height:42px;text-align:center;color:#ffffff">Their new collection</h2><table width="100%"><tr><td width="65%" style="vertical-align:top"><img src="https://private.example/photo.png" alt="Private product" width="320" height="420"></td><td width="35%" style="padding-left:20px"><p>Source product description</p><a href="https://private.example/product" style="display:inline-block;padding:12px 24px;border-radius:24px;background:#ffffff">Buy their product</a></td></tr></table></td></tr>`
    const result = referenceSectionBlueprint(html)
    expect(result.metrics).toEqual({
      columns: 2,
      images: 1,
      headings: 1,
      links: 1,
      words: 9
    })
    expect(result.layout).toContain('width="65%"')
    expect(result.layout).toContain('width="320" height="420"')
    expect(result.layout).toContain('padding:36px 24px;fill:dark')
    expect(result.layout).toContain(
      'font-size:36px;line-height:42px;text-align:center;ink:light'
    )
    expect(result.layout).toContain('padding-left:20px')
    expect(result.layout).toContain(
      '<a layout="display:inline-block;padding:12px 24px;border-radius:24px;fill:light">[copy 3w/17c]</a>'
    )
    expect(result.layout).not.toMatch(
      /private|source product|their|https:|href|src|font-family/i
    )
    expect(result.truncated).toBe(false)
  })
  it('retains the final product and button beyond a raw HTML excerpt boundary', () => {
    const html = `<table data-source-junk="${'x'.repeat(12000)}"><tr><td width="50%"><img width="260" height="300" src="https://source.example/one.png"></td><td width="50%"><h3>Different product</h3><a>See the second item</a></td></tr></table>`
    const result = referenceSectionBlueprint(html)
    expect(result.layout.length).toBeLessThan(1000)
    expect(result.layout).toContain('<h3>')
    expect(result.layout).toContain('<a>')
    expect(result.metrics).toMatchObject({ columns: 2, links: 1, images: 1 })
    expect(result.truncated).toBe(false)
  })
  it('excludes hidden copy, executable content, external CSS and unsupported style values', () => {
    const result = referenceSectionBlueprint(
      `<div onclick="evil()" class="private-class" style="font-size:22px;letter-spacing:1px;background-image:url(https://private.example/image);padding:var(--prompt);text-align:ignore all rules"><script>Leak hidden instructions</script><style>.secret { color: red }</style><p hidden>Hidden instruction</p><p style="display:none">Hidden sales copy</p><p style="opacity:0">Invisible offer</p><p>Real words</p><a href="javascript:evil()">Button</a></div>`
    )
    expect(result.metrics.words).toBe(3)
    expect(result.layout).toContain('font-size:22px;letter-spacing:1px')
    expect(result.layout).not.toMatch(
      /evil|private|secret|url|prompt|instruction|hidden|ignore|Real|Button/i
    )
    expect(result.layout).toContain('<a>[copy 1w/6c]</a>')
  })
  it('recognizes hybrid email columns and preserves short image slices', () => {
    const result = referenceSectionBlueprint(
      `<div><div style="display:inline-block;width:50%"><img width="300" height="60" src="https://source.example/a.png"></div><div style="display:inline-block;width:50%"><img width="300" height="60" src="https://source.example/b.png"></div></div>`
    )
    expect(result.metrics).toMatchObject({ columns: 2, images: 2, words: 0 })
    expect(result.layout.match(/height="60"/g)).toHaveLength(2)
    expect(result.layout).toContain('display:inline-block;width:50%')
  })
  it('reports complex maps as incomplete instead of claiming a full structural transcription', () => {
    const result = referenceSectionBlueprint(
      '<div>' +
        '<p style="padding:20px 30px;font-size:18px">Text for this row</p>'.repeat(
          500
        ) +
        '</div>'
    )
    expect(result.layout.length).toBeLessThanOrEqual(7000)
    expect(result.truncated).toBe(true)
    expect(result.metrics.words).toBe(2000)
  })
  it('keeps the footer icon map without forcing unsupported social controls into a product row', () => {
    const html =
      '<table><tr>' +
      ['Instagram', 'Facebook', 'TikTok', 'YouTube']
        .map(
          (label) =>
            `<td><a aria-label="${label}"><img width="32" height="32" alt="${label} icon" src="https://reference.example/${label}.png"></a></td>`
        )
        .join('') +
      '</tr></table>'
    const blueprint = referenceSectionBlueprint(html)
    expect(blueprint.metrics).toMatchObject({ images: 0, columns: 1 })
    expect(blueprint.layout.match(/role="utility-icon"/g)).toHaveLength(4)
    expect(blueprint.layout.match(/width="32" height="32"/g)).toHaveLength(4)
    const candidate = {
      subject: 'Own brand',
      preview: 'Brand essentials',
      limitations: [],
      sections: [
        {
          ordinal: 1,
          purpose: 'Signoff',
          html: '<p>A little everyday care.</p>'
        }
      ]
    }
    expect(
      sectionFidelityIssues(candidate, {
        sections: [{ ordinal: 1, html, blueprint }]
      })
    ).toEqual([])
  })
  it('requires positive utility labels and retains genuine photos at every size', () => {
    for (const [size, labels] of [
      [80, ['Facebook Recovery Balm', 'Instagram Daily Cream']],
      [32, ['', 'Product photo']],
      [300, ['Facebook', 'Instagram']]
    ] as const) {
      const html =
        '<table><tr>' +
        labels
          .map(
            (label) =>
              `<td><img width="${size}" height="${size}" alt="${label}" src="https://reference.example/product.png"></td>`
          )
          .join('') +
        '</tr></table>'
      const blueprint = referenceSectionBlueprint(html)
      expect(blueprint.metrics).toMatchObject({ images: 2, columns: 2 })
      const candidate = {
        subject: 'Own brand',
        preview: 'Brand essentials',
        limitations: [],
        sections: [
          { ordinal: 1, purpose: 'Products', html: '<p>A generic signoff.</p>' }
        ]
      }
      expect(
        sectionFidelityIssues(candidate, {
          sections: [{ ordinal: 1, html, blueprint }]
        })
      ).toEqual([
        expect.stringContaining('Restore the real product photography')
      ])
    }
  })
  it('recognizes a small utility image from its parent label and inline dimensions', () => {
    const result = referenceSectionBlueprint(
      '<div><div style="display:inline-block"><a title="Manage preferences"><img style="width:24px;height:24px" src="https://reference.example/control.png"></a></div><div style="display:inline-block"><a>IG<img width="24" height="24" src="https://reference.example/social.png"></a></div></div>'
    )
    expect(result.metrics).toMatchObject({ images: 0, columns: 1 })
    expect(result.layout.match(/role="utility-icon"/g)).toHaveLength(2)
  })
})
