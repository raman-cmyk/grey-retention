import { it, expect } from 'vitest'
import { checkCloneExportContent } from './clone-export-content'
const input = {
  texts: [
    { id: 'title', text: 'Skin & care', live: true },
    { id: 'ribbon', text: '20% off', live: false }
  ],
  links: ['https://example.com/shop']
}
const html =
  '<a href="https://example.com/shop"><div data-gros-live="title">Skin &amp; care</div><img src="https://example.com/image.png" alt="20% off"></a>'
it('checks decoded native words, live blocks, artwork alt text and actual native links', () => {
  expect(checkCloneExportContent(html, input)).toEqual([])
  expect(
    checkCloneExportContent(html.replace('data-gros-live="title"', ''), input)
  ).toContain('Live native text is missing or changed: title')
  expect(
    checkCloneExportContent(html.replace('alt="20% off"', 'alt=""'), input)
  ).toContain('Native artwork text is absent from accessible export: ribbon')
  expect(
    checkCloneExportContent(
      html.replace('https://example.com/shop', 'https://example.com/wrong'),
      input
    )
  ).toHaveLength(2)
})
it('cannot satisfy live text with a comment, script, duplicate block or invented identifier', () => {
  expect(
    checkCloneExportContent(
      html.replace('Skin &amp; care', '<!--Skin &amp; care-->'),
      input
    )
  ).toContain('Live native text is missing or changed: title')
  expect(
    checkCloneExportContent(
      html + '<div data-gros-live="title">Skin &amp; care</div>',
      input
    )
  ).toContain('Duplicate live text block: title')
  expect(
    checkCloneExportContent(
      html + '<div data-gros-live="invented">Added</div>',
      input
    )
  ).toContain('Unbound live text block: invented')
})
