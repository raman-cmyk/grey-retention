// @vitest-environment node
import { expect, it, vi } from 'vitest'
import sharp from 'sharp'
vi.mock('server-only', () => ({}))
import { uploadEvidence, visualEvidence } from './evidence'
import { emailCatalogClassifier } from './agent'

it('reads visible HTML copy without contacting linked or tracked artwork', async () => {
  const network = vi.spyOn(globalThis, 'fetch')
  try {
    const design =
      '<html><head><title>New collection</title></head><body><h1>Meet the summer collection</h1><img src="https://tracker.example/pixel"></body></html>'
    const result = await uploadEvidence('new.html', Buffer.from(design))
    expect(result.subject).toBe('New collection')
    expect(result.text).toContain('Meet the summer collection')
    expect(result.visuals).toEqual([])
    expect(network).not.toHaveBeenCalled()
  } finally {
    network.mockRestore()
  }
})

it('keeps multiple crops of a tall screenshot and rejects bytes pretending to be artwork', async () => {
  const image = await sharp({
    create: { width: 600, height: 3300, channels: 3, background: '#226950' }
  })
    .png()
    .toBuffer()
  const result = await visualEvidence(image)
  expect(result.visuals).toHaveLength(3)
  expect((await sharp(result.preview).metadata()).height).toBe(3300)
  await expect(visualEvidence(Buffer.from('<svg></svg>'))).rejects.toThrow(
    'unreadable_image'
  )
})

it('removes links and email addresses from text before labelling', () => {
  const input = emailCatalogClassifier.task({
    name: 'Order',
    subject: 'Receipt',
    text: 'For buyer@example.com at https://example.com/order/12',
    visuals: []
  })
  expect(input).toContain('[email address]')
  expect(input).not.toContain('example.com')
})
