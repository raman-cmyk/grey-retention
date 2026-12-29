// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'
vi.mock('server-only', () => ({}))
import { designDetailVisual } from './visual'

const email = (height: number) =>
  sharp({ create: { width: 750, height, channels: 3, background: '#fdf6e8' } })
    .jpeg()
    .toBuffer()

describe('a pack email as Claude sees it (FLOW-OFFER-001)', () => {
  it('is shown whole and then in parts it can read', async () => {
    const shown = await designDetailVisual(await email(6000), { name: 'Pack' })
    expect(shown.brief).toMatchObject({ name: 'Pack', parts: 5 })
    expect(shown.images).toHaveLength(6)
    const part = await sharp(
      Buffer.from(shown.images[1]!.data, 'base64')
    ).metadata()
    expect([part.width, part.height]).toEqual([750, 1200])
  })
  it('stays one picture when it is short', async () => {
    const shown = await designDetailVisual(await email(1200), {})
    expect(shown.images).toHaveLength(1)
  })
})
