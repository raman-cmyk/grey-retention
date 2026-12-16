// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import {
  clonePerceptualHash,
  clonePerceptualSimilarity
} from './clone-perceptual-hash'
it('detects duplicate image pixels after scaling without confusing a different layout', async () => {
  const a = await sharp(
      Buffer.from(
        '<svg width="100" height="100"><rect x="20" y="10" width="30" height="80" fill="#222"/><rect x="50" y="55" width="30" height="25" fill="#f00"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    b = await sharp(a).resize(200, 200).png().toBuffer(),
    c = await sharp(
      Buffer.from(
        '<svg width="100" height="100"><circle cx="75" cy="30" r="20" fill="#222"/><rect x="5" y="80" width="80" height="10" fill="#0f0"/></svg>'
      )
    )
      .png()
      .toBuffer(),
    x = await clonePerceptualHash(a),
    y = await clonePerceptualHash(b),
    z = await clonePerceptualHash(c)
  expect(clonePerceptualSimilarity(x, y)).toBeGreaterThan(0.9)
  expect(clonePerceptualSimilarity(x, z)).toBeLessThan(0.95)
  expect(() => clonePerceptualSimilarity('invalid', x)).toThrow('invalid')
})
