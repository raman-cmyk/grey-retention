import { describe, expect, it } from 'vitest'
import { imageSize } from './dimensions'

describe('image size', () => {
  it('reads a PNG header', () => {
    const png = new Uint8Array(24)
    png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    new DataView(png.buffer).setUint32(16, 800)
    new DataView(png.buffer).setUint32(20, 1200)
    expect(imageSize(png)).toEqual({ width: 800, height: 1200 })
  })

  it('reads a JPEG start-of-frame', () => {
    const jpeg = Uint8Array.from([
      0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0x00, 0x00, 0xff, 0xc0, 0x00, 0x11,
      0x08, 0x02, 0x58, 0x03, 0x20, 0x03, 0x01, 0x00, 0x00, 0x00
    ])
    expect(imageSize(jpeg)).toEqual({ width: 800, height: 600 })
  })

  it('says nothing for anything else', () => {
    expect(imageSize(new Uint8Array([1, 2, 3]))).toBeNull()
  })
})
