// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { driveFolder, driveImages, publicDrive } from './public-drive'
import { fixtureGraphic } from './fixture-adapters'
import type { ImageFetcher } from '@/lib/providers/image-fetch'

const folder =
  'https://drive.google.com/drive/folders/folder123456789?usp=sharing'
const file = { id: 'image123456789', name: 'Product & detail.png' }
const entry = (id = file.id, name = file.name) =>
  `<div class="flip-entry"><a href="https://drive.google.com/file/d/${id}/view?resourcekey=resource123456"><div>${name.replaceAll('&', '&amp;')}</div></a></div>`
const text = (value: string) => ({
  ok: true as const,
  bytes: new TextEncoder().encode(value)
})

describe('public Drive image intake', () => {
  it('accepts folder links and preserves resource keys', () => {
    expect(driveFolder(folder)).toEqual({ id: 'folder123456789' })
    expect(
      driveFolder(
        'https://drive.google.com/drive/u/0/folders/folder123456789?resourcekey=resource123456'
      )
    ).toEqual({ id: 'folder123456789', resourceKey: 'resource123456' })
  })
  it.each([
    'http://drive.google.com/drive/folders/folder123456789',
    'https://drive.google.com.evil.test/drive/folders/folder123456789',
    'https://user:pass@drive.google.com/drive/folders/folder123456789',
    'https://drive.google.com:999/drive/folders/folder123456789',
    'http://127.0.0.1/file.png',
    'https://drive.google.com/file/d/image123456789/view',
    'not a link'
  ])('rejects unsafe or non-folder link %s', (link) => {
    expect(() => driveFolder(link)).toThrow()
  })
  it('uses rendered file links, decodes names and ignores scripts, folders, unsupported files and duplicate links', () => {
    const html =
      entry() +
      entry() +
      entry('document123456', 'notes.pdf') +
      `<a href="/drive/folders/subfolder123456">Folder.png</a><a href="https://evil.test/file/d/image987654321/view">fake.png</a><script>${entry('hidden1234567', 'secret.png')}</script>`
    expect(driveImages(html)).toEqual({
      files: [{ ...file, resourceKey: 'resource123456' }],
      limited: false
    })
  })
  it('caps the list and reports the limit', () => {
    const result = driveImages(
      Array.from({ length: 101 }, (_, i) => entry(`image123456_${i}`)).join('')
    )
    expect(result.files).toHaveLength(100)
    expect(result.limited).toBe(true)
  })
  it('constructs a fixed folder endpoint with bounded reads', async () => {
    const fetch = vi.fn<ImageFetcher['fetch']>(async () => text(entry()))
    await expect(publicDrive({ fetch }).list(folder)).resolves.toHaveProperty(
      'files.0.id',
      file.id
    )
    const url = new URL(fetch.mock.calls[0]![0] as unknown as string)
    expect(url.origin + url.pathname).toBe(
      'https://drive.google.com/embeddedfolderview'
    )
    expect(url.searchParams.get('id')).toBe('folder123456789')
  })
  it('reports private, empty and inaccessible folders without sample images', async () => {
    await expect(
      publicDrive({ fetch: async () => text('<h1>Sign in</h1>') }).list(folder)
    ).rejects.toThrow('No accessible')
    await expect(
      publicDrive({
        fetch: async () => ({ ok: false, failure: 'blocked' })
      }).list(folder)
    ).rejects.toThrow('Could not open')
  })
  it('downloads and validates original raster bytes and rejects HTML masquerading as an image', async () => {
    const fetch = vi.fn(async () => ({
      ok: true as const,
      bytes: fixtureGraphic(1)
    }))
    await expect(publicDrive({ fetch }).download(file)).resolves.toMatchObject({
      name: file.name,
      mediaType: 'image/png'
    })
    expect(fetch).toHaveBeenCalledWith(
      'https://drive.google.com/uc?export=download&id=image123456789',
      { maxBytes: 10 * 1024 * 1024, timeoutMs: 10000 }
    )
    await expect(
      publicDrive({
        fetch: async () => text('<html>Google download confirmation</html>')
      }).download(file)
    ).rejects.toThrow()
  })
})

describe('Drive subfolders', () => {
  const child = (id: string) =>
    `<a href="https://drive.google.com/drive/folders/${id}">Product photos</a>`
  it('finds images inside subfolders and does not traverse cycles twice', async () => {
    const fetch = vi.fn<ImageFetcher['fetch']>(async (url) => {
      const id = new URL(url).searchParams.get('id')
      return text(
        id === 'folder123456789'
          ? child('nested123456789')
          : entry() + child('folder123456789')
      )
    })
    const result = await publicDrive({ fetch }).list(folder)
    expect(result.files).toHaveLength(1)
    expect(result.limited).toBe(false)
    expect(fetch).toHaveBeenCalledTimes(2)
  })
  it('preserves accessible images and reports unreadable subfolders', async () => {
    const result = await publicDrive({
      fetch: async (url) =>
        new URL(url).searchParams.get('id') === 'folder123456789'
          ? text(entry() + child('nested123456789'))
          : { ok: false, failure: 'blocked' }
    }).list(folder)
    expect(result.files).toHaveLength(1)
    expect(result.warnings).toEqual([
      '1 subfolder could not be read. Images inside were skipped.'
    ])
  })
  it('stops at the folder budget and makes the incomplete preview explicit', async () => {
    const fetch = vi.fn<ImageFetcher['fetch']>(async (url) =>
      text(
        new URL(url).searchParams.get('id') === 'folder123456789'
          ? entry() +
              Array.from({ length: 30 }, (_, i) =>
                child(`nested123456_${i}`)
              ).join('')
          : '<div>No files</div>'
      )
    )
    const result = await publicDrive({ fetch }).list(folder)
    expect(fetch).toHaveBeenCalledTimes(20)
    expect(result.limited).toBe(true)
  })
})
