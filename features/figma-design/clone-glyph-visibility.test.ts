// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { cloneGlyphVisibility } from './clone-glyph-visibility'
import type { NativeInkFit } from './clone-native-text'
it('requires actual final pixels, not only live text properties or a prior fit receipt', async () => {
  const glyph = await sharp(
      Buffer.from(
        '<svg width="100" height="80"><rect width="100" height="80" fill="white"/><path d="M22 22h3v16h-3z M30 22h3v16h-3z" fill="black"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    render = await sharp(
      Buffer.from(
        '<svg width="100" height="80"><rect width="100" height="80" fill="#eeeeee"/><path d="M22 22h3v16h-3z M30 22h3v16h-3z" fill="#111111"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    fit = {
      ink: { x: 22, y: 22, width: 11, height: 16 },
      offset: { x: 2, y: 2 }
    } as NativeInkFit,
    node = {
      box: { x: 20, y: 20, width: 60, height: 40 },
      rotation: 0,
      colours: ['#111111']
    }
  expect((await cloneGlyphVisibility({ glyph, render, fit, node })).share).toBe(
    1
  )
  const blank = await sharp({
    create: { width: 100, height: 80, channels: 3, background: '#eeeeee' }
  })
    .png()
    .toBuffer()
  expect(
    (await cloneGlyphVisibility({ glyph, render: blank, fit, node })).share
  ).toBe(0)
  expect(
    (
      await cloneGlyphVisibility({
        glyph,
        render: blank,
        fit,
        node: { ...node, colours: ['#eeeeee'] }
      })
    ).share
  ).toBe(0)
})
