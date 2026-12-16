import type { BrandArchive } from '../../features/figma-design/archive'
export function syncBrandArchive(
  directory: string,
  input: { archive: BrandArchive; sessionId: string; assetHosts?: string[] },
  perform?: (...args: unknown[]) => Promise<unknown>
): Promise<{
  revision: string
  done: boolean
  complete?: boolean
  totalRecords?: number
  totalImages?: number
  pageId?: string
}>
