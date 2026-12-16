// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { measuredTextFromTsv, detailedTextFromTsv } from './clone-ocr.mjs'
describe('code OCR coordinates', () => {
  it('retains separate measured words for mixed text runs', () => {
    const tsv =
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t10\t20\t40\t24\t98\tGifts\n5\t1\t1\t1\t1\t2\t55\t20\t50\t20\t87\tunder $20'
    const result = detailedTextFromTsv(tsv, 's1')
    expect(result).toHaveLength(1)
    expect(result[0].words.map((w) => w.text)).toEqual(['Gifts', 'under $20'])
    expect(result[0].words[0].box.height).toBe(24)
    expect(result[0].words[1].box.height).toBe(20)
    expect(result[0].box).toEqual({ x: 10, y: 20, width: 95, height: 24 })
  })
  it('merges only the actual words on one measured line and preserves low confidence', () => {
    const tsv =
      'level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext\n5\t1\t1\t1\t1\t1\t10\t20\t40\t14\t98\tHello\n5\t1\t1\t1\t1\t2\t55\t20\t42\t14\t63\tworld'
    const result = measuredTextFromTsv(tsv, 's1', {
      path: 's0.i0',
      x: 5,
      y: 10
    })
    expect(result).toHaveLength(1)
    expect(result[0]).toMatchObject({
      path: 's0.i0',
      text: 'Hello world',
      box: { x: 5, y: 10, width: 87, height: 14 },
      confidence: 0.63
    })
  })
})
