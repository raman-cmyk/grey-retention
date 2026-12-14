import type { ImageFetcher } from '@/lib/providers/image-fetch'
import type { PopupContent } from './content'

/**
 * POP-AUTO-102: the automatic checks before a popup goes live, beside the
 * fit (measured on the Ready screen) and the server's own checks (offer
 * still approved, list exists in the connected account). Each asks the
 * open internet once, through a guarded fetcher (public addresses only,
 * a byte cap and a deadline): does the photo load, does the logo load, do
 * the brand fonts load (else the popup falls back to a standard font), and
 * does the privacy link answer. Sample mode uses a fetcher with no network.
 */

export type Check = 'ok' | 'broken' | 'none'
export type FontCheck = 'ok' | 'fallback' | 'none'

export type Preflight = {
  image: Check
  logo: Check
  fonts: FontCheck
  privacy: Check
}

export type PreflightFetchers = {
  images: ImageFetcher
  fonts: ImageFetcher
  pages: ImageFetcher
}

/** Enough to know a file answers; a bigger one still loaded. */
const probeBytes = 256 * 1024
export const preflightTimeoutMs = 4_000

async function answers(
  fetcher: ImageFetcher,
  url: string,
  timeoutMs: number
): Promise<boolean> {
  try {
    const got = await fetcher.fetch(url, { maxBytes: probeBytes, timeoutMs })
    return got.ok || got.failure === 'too_large'
  } catch {
    return false
  }
}

export async function runPreflight(
  content: Pick<PopupContent, 'values' | 'fontFaces'>,
  fetchers: PreflightFetchers,
  timeoutMs = preflightTimeoutMs
): Promise<Preflight> {
  const { image, logo, privacyUrl } = content.values
  const check = async (f: ImageFetcher, url: string): Promise<Check> =>
    url ? ((await answers(f, url, timeoutMs)) ? 'ok' : 'broken') : 'none'
  const faces = [...new Set(content.fontFaces.map((f) => f.url))].slice(0, 4)
  const [imageOk, logoOk, privacyOk, fontsOk] = await Promise.all([
    check(fetchers.images, image),
    check(fetchers.images, logo),
    check(fetchers.pages, privacyUrl),
    Promise.all(faces.map((url) => answers(fetchers.fonts, url, timeoutMs)))
  ])
  return {
    image: imageOk,
    logo: logoOk,
    privacy: privacyOk,
    fonts:
      faces.length === 0 ? 'none' : fontsOk.every(Boolean) ? 'ok' : 'fallback'
  }
}
