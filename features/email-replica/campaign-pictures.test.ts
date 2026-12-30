// @vitest-environment node
import { parse, serialize } from 'parse5'
import { describe, expect, it } from 'vitest'
import { campaignPictures, replaceCampaignPictures } from './campaign-pictures'

const html = `<html><body>
<img src="https://shop.example/logo.png" alt="Logo" width="200">
<h1>Get the most</h1>
<a href="https://shop.example/products/balm?utm_source=email"><img src="https://shop.example/a.jpg" alt="Jar" width="600" height="400" style="display:block;height:400px;max-height:500px" srcset="x 2x"></a>
<p>How much to use</p>
<img src="https://shop.example/dot.gif" width="1" alt="">
<div style="display:none"><img src="https://shop.example/hidden.jpg" alt="Hidden"></div>
<h2>A resolution</h2><img src="https://shop.example/b.jpg" alt="Hand" style="height:200px;object-fit:cover"><p>Shop</p>
<!--gros-footer--><img src="https://shop.example/footer.png" alt="Footer"><!--/gros-footer-->
</body></html>`

describe('pictures of a finished email', () => {
  it('lists them from top to bottom with the words around them, without the footer', () => {
    const found = campaignPictures(html)
    expect(found.map(({ alt, position }) => [alt, position])).toEqual([
      ['Logo', 0],
      ['Jar', 1],
      ['Hand', 3]
    ])
    expect(found.at(-1)).toMatchObject({
      above: 'A resolution',
      below: 'Shop',
      link: null
    })
    expect(found[1]!.link).toContain('/products/balm')
  })
  it('puts the new photo in that place only, and never stretches it', () => {
    const doc = parse(html)
    replaceCampaignPictures(doc, [
      { position: 1, to: 'https://shop.example/new.jpg', alt: 'Person' },
      { position: 3, to: 'https://shop.example/last.jpg', alt: 'Holding "it"' }
    ])
    const out = serialize(doc)
    expect(out).toContain(
      '<img src="https://shop.example/new.jpg" alt="Person" width="600" style="display:block;max-height:500px;height:auto">'
    )
    expect(out).toContain('style="height:200px;object-fit:cover"')
    expect(out).toContain('https://shop.example/logo.png')
    expect(out).not.toContain('a.jpg')
    expect(out).not.toContain('b.jpg')
    expect(() =>
      replaceCampaignPictures(parse(html), [
        { position: 40, to: 'https://shop.example/new.jpg', alt: '' }
      ])
    ).toThrow('Reopen')
  })
})
