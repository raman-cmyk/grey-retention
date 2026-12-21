import 'server-only'
import { createImageFetcher } from '@/features/competitors/inbox/image-fetch'
import { publicDrive } from './public-drive'

// No cookies or Google account credentials; every redirect is checked too.
const adapter = publicDrive(
  createImageFetcher({
    protocols: ['https:'],
    ports: ['443'],
    allowHost: (host) =>
      host === 'drive.google.com' ||
      host === 'drive.usercontent.google.com' ||
      host.endsWith('.googleusercontent.com'),
    accept: 'text/html,image/png,image/jpeg,image/webp'
  })
)

// Public folder metadata only; no cookies or private Drive session. Bounded,
// short caching avoids re-crawling a tree for every two-image import batch.
const cache = new Map<
  string,
  { at: number; listing: Awaited<ReturnType<typeof adapter.list>> }
>()
export const livePublicDrive = {
  async list(link: string) {
    const found = cache.get(link)
    if (found && Date.now() - found.at < 60000) return found.listing
    const listing = await adapter.list(link)
    if (cache.size >= 20) cache.delete(cache.keys().next().value!)
    cache.set(link, { at: Date.now(), listing })
    return listing
  },
  download: adapter.download
}
