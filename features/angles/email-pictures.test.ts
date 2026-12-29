// @vitest-environment node
import sharp from 'sharp'
import { describe, expect, it, vi } from 'vitest'

vi.mock('server-only', () => ({}))
import type { Ask } from '@/features/intelligence/passes'
import type { FetchedImage } from '@/lib/providers/image-fetch'
import {
  maxPictureWords,
  pictureSheets,
  readPictureWords
} from './email-pictures'

const picture = async (width: number, height: number, color = '#336699') =>
  new Uint8Array(
    await sharp({
      create: { width, height, channels: 3, background: color }
    })
      .png()
      .toBuffer()
  )
const sizes = async (sheets: { base64: string }[]) =>
  Promise.all(
    sheets.map(async (s) => {
      const { width, height } = await sharp(
        Buffer.from(s.base64, 'base64')
      ).metadata()
      return [width, height]
    })
  )
const gone: FetchedImage = { ok: false, failure: 'broken', status: 404 }
const host = (
  pictures: Record<string, Uint8Array>,
  otherwise: FetchedImage = gone
) => ({
  fetch: vi.fn(async (url: string): Promise<FetchedImage> => {
    const bytes = pictures[url]
    return bytes ? { ok: true, bytes } : otherwise
  })
})
const says = (content: unknown, over = {}) =>
  vi.fn(async () => ({
    ok: true,
    provider: 'gemini',
    model: 'm',
    content,
    ...over
  }))
const read = (
  html: string,
  fetcher: ReturnType<typeof host>,
  ask: unknown,
  last = false
) => readPictureWords(html, fetcher, ask as Ask, 'email-pictures:t', last)

describe('the pictures of a sent email as sheets (ANGLE-009)', () => {
  it('puts the pictures under each other and leaves out icons', async () => {
    const sheets = await pictureSheets([
      await picture(1_200, 600),
      await picture(48, 48),
      await picture(1, 1),
      new TextEncoder().encode('<svg xmlns="http://www.w3.org/2000/svg"/>'),
      await picture(600, 400)
    ])
    expect(sheets).toHaveLength(1)
    expect(sheets[0]!.mediaType).toBe('image/jpeg')
    // 1200 wide becomes 640 wide; a smaller one is never blown up.
    expect(await sizes(sheets)).toEqual([[640, 720]])
  })

  it('cuts a long email in sheets that overlap, at most eight', async () => {
    expect(
      await sizes(await pictureSheets([await picture(640, 2_400)]))
    ).toEqual([
      [640, 1_200],
      [640, 1_200],
      [640, 160]
    ])
    const most = await sizes(
      await pictureSheets([
        await picture(640, 9_000),
        await picture(640, 9_000),
        await picture(640, 500)
      ])
    )
    expect(most).toHaveLength(8)
    expect(most.at(-1)).toEqual([640, 1_200])
  })

  it('has no sheet without a picture that can hold words', async () => {
    expect(await pictureSheets([])).toEqual([])
    expect(await pictureSheets([await picture(120, 40)])).toEqual([])
    expect(
      await pictureSheets([Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2])])
    ).toEqual([])
  })
})

describe('the words on the pictures of a sent email (ANGLE-009)', () => {
  const html =
    '<img src="https://cdn.example/a.png"><img src="https://cdn.example/b.png">'

  it('reads them with one question and gives plain lines', async () => {
    const fetcher = host({
      'https://cdn.example/a.png': await picture(600, 300),
      'https://cdn.example/b.png': await picture(600, 300)
    })
    const ask = says({
      lines: [
        'One pan does  the work of five.',
        7,
        '',
        'See https://shop.example/pan {{ name }} today'
      ]
    })
    expect(await read(html, fetcher, ask)).toEqual({
      words: 'One pan does the work of five.\nSee today'
    })
    expect(ask).toHaveBeenCalledTimes(1)
    expect(ask).toHaveBeenCalledWith(
      expect.objectContaining({ name: 'email-picture-reader' }),
      { sheets: [expect.objectContaining({ mediaType: 'image/jpeg' })] },
      { callerKey: 'email-pictures:t', tier: 'label', industry: null }
    )
  })

  it('asks nothing for an email without pictures or with icons only', async () => {
    const ask = says({ lines: ['x'] })
    const icon = host({ 'https://cdn.example/a.png': await picture(32, 32) })
    expect(await read('<p>Only text</p>', icon, ask)).toEqual({ words: null })
    expect(icon.fetch).not.toHaveBeenCalled()
    expect(await read(html, icon, ask)).toEqual({ words: null })
    expect(ask).not.toHaveBeenCalled()
  })

  it('reads the pictures that open, and says when none does', async () => {
    const ask = says({ lines: [] })
    const one = host({ 'https://cdn.example/b.png': await picture(600, 300) })
    expect(await read(html, one, ask)).toEqual({ words: null })
    expect(ask).toHaveBeenCalledTimes(1)
    // All gone for good, or an old address without https: nothing waits.
    expect(await read(html, host({}), ask)).toEqual({ words: null })
    const never = host({})
    expect(
      await read('<img src="http://cdn.example/a.png">', never, ask)
    ).toEqual({ words: null })
    expect(never.fetch).not.toHaveBeenCalled()
    expect(ask).toHaveBeenCalledTimes(1)
  })

  it.each<FetchedImage>([
    { ok: false, failure: 'broken', status: 403 },
    { ok: false, failure: 'broken', status: 204 },
    { ok: false, failure: 'broken' },
    { ok: false, failure: 'blocked' },
    { ok: false, failure: 'too_large' }
  ])('never waits for a dead icon in every email (%o)', async (dead) => {
    const one = { 'https://cdn.example/b.png': await picture(600, 300) }
    expect(
      await read(html, host(one, dead), says({ lines: ['Built to last.'] }))
    ).toEqual({ words: 'Built to last.' })
  })

  it('tries again when no picture could be reached at all', async () => {
    const lost = host({}, { ok: false, failure: 'broken' })
    expect(await read(html, lost, says({ lines: [] }))).toEqual({
      failed: 'pictures_not_opened'
    })
  })

  it.each<FetchedImage>([
    { ok: false, failure: 'timeout' },
    { ok: false, failure: 'broken', status: 429 },
    { ok: false, failure: 'broken', status: 503 }
  ])('pays for no email while a picture may still open (%o)', async (late) => {
    const ask = says({ lines: ['Built to last.'] })
    const half = { 'https://cdn.example/b.png': await picture(600, 300) }
    expect(await read(html, host(half, late), ask)).toEqual({
      failed: 'pictures_not_opened'
    })
    expect(ask).not.toHaveBeenCalled()
    // On the last try the others are read without it.
    expect(await read(html, host(half, late), ask, true)).toEqual({
      words: 'Built to last.'
    })
    expect(await read(html, host({}, late), ask, true)).toEqual({
      failed: 'pictures_not_opened'
    })
  })

  it('keeps words the database takes, also cut at an emoji', async () => {
    const fetcher = host({
      'https://cdn.example/a.png': await picture(600, 300)
    })
    const ask = says({ lines: [`${'a'.repeat(maxPictureWords - 1)}🧴🧴`] })
    const answer = await read(html, fetcher, ask)
    const words = 'words' in answer ? answer.words! : ''
    expect(words.isWellFormed()).toBe(true)
    expect([...words]).toHaveLength(maxPictureWords)
    expect(words.endsWith('a🧴')).toBe(true)
  })

  it('never takes a failed or fake answer for the email’s words', async () => {
    const fetcher = host({
      'https://cdn.example/a.png': await picture(600, 300)
    })
    for (const [ask, failed] of [
      [async () => ({ ok: false, code: 'cap_reached' }), 'cap_reached'],
      [says(null, { provider: 'fake' }), 'fake_ai'],
      [says({ words: 'x' }), 'model_unusable'],
      [
        async () => {
          throw new Error('x')
        },
        'model_failed'
      ]
    ] as const)
      expect(await read(html, fetcher, ask)).toEqual({ failed })
  })
})
