import 'server-only'
import {
  createImageFetcher,
  sampleImageFetcher
} from '@/features/competitors/inbox/image-fetch'
import { getServerEnvironment } from '@/lib/env/server'
import { logger } from '@/lib/logger'
import type { PopupContent } from './content'
import {
  runPreflight,
  type Preflight,
  type PreflightFetchers
} from './preflight'

/**
 * POP-AUTO-102: the preflight's fetchers. Live only when the server runs
 * with real adapters (`ADAPTER_MODE=real`); otherwise the sample fetcher,
 * which never touches the network.
 */
const live: PreflightFetchers = {
  images: createImageFetcher({ types: /^image\//i }),
  fonts: createImageFetcher({
    accept: 'font/woff2,font/woff,application/octet-stream',
    types: /^(?:font\/|application\/(?:font|x-font|octet-stream))/i,
    protocols: ['https:'],
    ports: ['443']
  }),
  pages: createImageFetcher({
    accept: 'text/html,application/xhtml+xml',
    types: /^(?:text\/html|application\/xhtml\+xml)/i
  })
}
const sample: PreflightFetchers = {
  images: sampleImageFetcher,
  fonts: sampleImageFetcher,
  pages: sampleImageFetcher
}

export function preflightFetchers(): PreflightFetchers {
  return getServerEnvironment().ADAPTER_MODE === 'real' ? live : sample
}

/** The preflight, never throwing: a check that cannot run counts as broken. */
export async function preflight(
  content: Pick<PopupContent, 'values' | 'fontFaces'>
): Promise<Preflight> {
  try {
    return await runPreflight(content, preflightFetchers())
  } catch (error) {
    logger.warn('popups.preflight_failed', {
      error: error instanceof Error ? error.message : 'unknown'
    })
    const set = (v: string) => (v ? 'broken' : 'none') as 'broken' | 'none'
    return {
      image: set(content.values.image),
      logo: set(content.values.logo),
      fonts: content.fontFaces.length ? 'fallback' : 'none',
      privacy: set(content.values.privacyUrl)
    }
  }
}
