import { describe, expect, it, vi } from 'vitest'
import type { ImageFetcher } from '@/lib/providers/image-fetch'
import { parseContent } from './content'
import { runPreflight } from './preflight'
import { preflightStops } from './ready'

const fetcher = (bad: RegExp, big?: RegExp): ImageFetcher => ({
  fetch: vi.fn(async (url: string) =>
    bad.test(url)
      ? { ok: false as const, failure: 'broken' as const }
      : big?.test(url)
        ? { ok: false as const, failure: 'too_large' as const }
        : { ok: true as const, bytes: new Uint8Array([1]) }
  )
})

const content = (values: Record<string, string>, fonts: string[] = []) =>
  parseContent({
    values,
    fontFaces: fonts.map((url) => ({
      family: 'Brand Sans',
      url,
      weight: 400,
      italic: false
    }))
  }).content

describe('preflight (POP-AUTO-102)', () => {
  it('checks the photo, logo, fonts and privacy link that are set', async () => {
    const ok = fetcher(/never/)
    const result = await runPreflight(
      content(
        {
          image: 'https://cdn.example.com/photo.jpg',
          logo: 'https://cdn.example.com/logo.png',
          privacyUrl: 'https://shop.example.com/policies/privacy-policy'
        },
        ['https://cdn.example.com/brand.woff2']
      ),
      { images: ok, fonts: ok, pages: ok }
    )
    expect(result).toEqual({
      image: 'ok',
      logo: 'ok',
      fonts: 'ok',
      privacy: 'ok'
    })
  })

  it('says broken for what does not answer, and a big file still counts as loaded', async () => {
    const f = fetcher(/photo|privacy/, /logo/)
    const result = await runPreflight(
      content(
        {
          image: 'https://cdn.example.com/photo.jpg',
          logo: 'https://cdn.example.com/logo.png',
          privacyUrl: 'https://shop.example.com/privacy'
        },
        ['https://cdn.example.com/a.woff2', 'https://fonts.example.com/b.woff2']
      ),
      {
        images: f,
        pages: f,
        fonts: fetcher(/fonts\.example/)
      }
    )
    expect(result).toEqual({
      image: 'broken',
      logo: 'ok',
      fonts: 'fallback',
      privacy: 'broken'
    })
  })

  it('checks nothing that is not set, and a fetcher that throws counts as broken', async () => {
    const throwing: ImageFetcher = {
      fetch: vi.fn(async () => {
        throw new Error('boom')
      })
    }
    expect(
      await runPreflight(content({}), {
        images: throwing,
        fonts: throwing,
        pages: throwing
      })
    ).toEqual({ image: 'none', logo: 'none', fonts: 'none', privacy: 'none' })
    expect(throwing.fetch).not.toHaveBeenCalled()
    expect(
      (
        await runPreflight(
          content({ image: 'https://cdn.example.com/p.jpg' }),
          {
            images: throwing,
            fonts: throwing,
            pages: throwing
          }
        )
      ).image
    ).toBe('broken')
  })

  it('stops going live for a broken photo, logo or privacy link, never for a font', () => {
    const fine = {
      image: 'ok',
      logo: 'ok',
      fonts: 'fallback',
      privacy: 'ok'
    } as const
    expect(preflightStops(fine)).toBeNull()
    expect(preflightStops({ ...fine, image: 'broken' })).toMatch(/photo/)
    expect(preflightStops({ ...fine, logo: 'broken' })).toMatch(/logo/)
    expect(preflightStops({ ...fine, privacy: 'broken' })).toMatch(/privacy/)
  })
})
