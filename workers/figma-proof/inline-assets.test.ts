// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { inlineAssets } from './inline-assets.mjs'
const png = Buffer.alloc(24)
Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png)
const jpeg = Buffer.from([255, 216, 255, 224, 0, 16])
describe('inline MCP preview extraction', () => {
  it('handles actual SDK source blocks in both JPEG and PNG formats', () => {
    const result = inlineAssets({
      content: [
        { type: 'text', text: 'metadata' },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/jpeg',
            data: jpeg.toString('base64')
          }
        },
        {
          type: 'image',
          source: {
            type: 'base64',
            media_type: 'image/png',
            data: png.toString('base64')
          }
        }
      ]
    })
    expect(result.map((r) => r.extension)).toEqual(['jpg', 'png'])
    expect(result[1].bytes).toEqual(png)
  })
  it('also supports raw MCP image blocks', () => {
    expect(
      inlineAssets({
        content: [
          { type: 'image', mimeType: 'image/png', data: png.toString('base64') }
        ]
      })
    ).toHaveLength(1)
  })
  it('does not treat short-lived asset URLs or empty HTTP 202 results as downloaded previews', () => {
    for (const content of [
      [],
      [
        {
          type: 'text',
          text: '{"image_url":"https://www.figma.com/api/mcp/asset/example.png"}'
        }
      ]
    ])
      expect(() => inlineAssets({ content })).toThrow('inline_previews_missing')
  })
  it('rejects MIME/signature mismatches, unsupported data and failed tool results', () => {
    expect(() => inlineAssets({ isError: true })).toThrow('figma_tool_failed')
    for (const source of [
      { type: 'url', url: 'https://example.com' },
      { type: 'base64', media_type: 'text/html', data: png.toString('base64') },
      { type: 'base64', media_type: 'image/png', data: jpeg.toString('base64') }
    ])
      expect(() =>
        inlineAssets({ content: [{ type: 'image', source }] })
      ).toThrow()
  })
})
