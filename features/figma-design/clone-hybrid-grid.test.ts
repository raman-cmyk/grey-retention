// @vitest-environment node
import { it, expect } from 'vitest'
import {
  hybridCloneGrid,
  hybridGridHtml,
  type HybridText
} from './clone-hybrid-grid'
const text: HybridText = {
  id: 'headline',
  box: { x: 20, y: 10, width: 160, height: 30 },
  background: '#ffffff',
  link: 'https://brand.example/shop',
  align: 'left',
  runs: [
    {
      text: 'Live heading',
      family: 'Brand Sans',
      size: 24,
      weight: 700,
      italic: false,
      colour: '#111111',
      lineHeight: 30,
      letterSpacing: 0
    }
  ]
}
it('covers the native canvas once, retains live text spans and preserves image destinations', () => {
  const grid = hybridCloneGrid(
    200,
    150,
    [text],
    [
      {
        id: 'product',
        box: { x: 50, y: 60, width: 100, height: 80 },
        url: 'https://brand.example/product',
        alt: 'Actual product'
      }
    ]
  )
  expect(
    grid.cells.reduce((n, c) => n + c.box.width * c.box.height, 0)
  ).toBeCloseTo(30000)
  expect(grid.cells.filter((c) => c.text)).toHaveLength(1)
  expect(
    grid.cells.some((c) => c.link === 'https://brand.example/product')
  ).toBe(true)
  for (const [i, a] of grid.cells.entries())
    for (const b of grid.cells.slice(i + 1))
      expect(
        Math.max(
          0,
          Math.min(a.box.x + a.box.width, b.box.x + b.box.width) -
            Math.max(a.box.x, b.box.x)
        ) *
          Math.max(
            0,
            Math.min(a.box.y + a.box.height, b.box.y + b.box.height) -
              Math.max(a.box.y, b.box.y)
          )
      ).toBe(0)
  const slices = Object.fromEntries(
    grid.cells
      .filter((c) => c.sliceKey)
      .map((c) => [
        c.sliceKey!,
        'https://assets.example/' + c.sliceKey + '.png'
      ])
  )
  const html = hybridGridHtml(grid, slices)
  expect(html).toContain('Live heading')
  expect(html).toContain('https://brand.example/product')
  expect(html).toContain('Actual product')
  expect(html).toContain('rowspan=')
  expect(() => hybridGridHtml(grid, {})).toThrow('native_slice_missing')
})
it('rejects overlapping live text instead of silently rasterizing ordinary text', () => {
  expect(() =>
    hybridCloneGrid(200, 150, [text, { ...text, id: 'overlap' }], [])
  ).toThrow('live_text_overlap')
  expect(() =>
    hybridCloneGrid(200, 150, [{ ...text, box: { ...text.box, x: -1 } }], [])
  ).toThrow('outside_section')
})
