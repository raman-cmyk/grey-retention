// @vitest-environment node
import { it, expect } from 'vitest'
import sharp from 'sharp'
import { cloneSocialIconSvg } from './clone-social-icons'
it('renders fixed monochrome platform vectors without a remote dependency or an invented network link', async () => {
  for (const name of [
    'facebook',
    'instagram',
    'tiktok',
    'youtube',
    'pinterest',
    'x'
  ]) {
    const svg = cloneSocialIconSvg(
      name,
      'https://' + (name === 'x' ? 'x' : name) + '.com/synthetic',
      '#222222'
    )
    expect(svg).not.toBeNull()
    const alpha = await sharp(Buffer.from(svg!)).ensureAlpha().stats()
    expect(alpha.channels[3].max).toBe(255)
  }
  expect(
    cloneSocialIconSvg('instagram', 'https://facebook.com/synthetic', '#222222')
  ).toBeNull()
  expect(
    cloneSocialIconSvg(
      'instagram',
      'https://instagram.com.evil.test/synthetic',
      '#222222'
    )
  ).toBeNull()
  expect(
    cloneSocialIconSvg('made up', 'https://instagram.com/synthetic', '#222222')
  ).toBeNull()
  expect(
    cloneSocialIconSvg('instagram', 'http://instagram.com/synthetic', '#222222')
  ).toBeNull()
})
