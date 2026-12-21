export function assetUrl(value: string, hosts: string[]): string
export function syncAssets(input: {
  directory: string
  folder: string
  fileKey: string
  sessionId: string
  urls: string[]
  allowedHosts?: string[]
  allowMissing?: boolean
  prepared?: Record<string, { bytes: Uint8Array; mediaType: string }>
  perform?: (...args: unknown[]) => Promise<unknown>
  fetcher?: typeof fetch
}): Promise<{
  fileKey: string
  failures: { url: string; reason: string }[]
  images: Record<
    string,
    { nodeId: string; imageHash: string; sourceDigest?: string }
  >
}>
