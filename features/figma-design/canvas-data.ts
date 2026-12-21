/** Non-secret resource label; image hashes and the owned inventory still enforce ownership. */
export function canvasAssetIdentity(url: string) {
  const value = url.split('?')[0]!
  let a = 2166136261,
    b = 2246822507
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i)
    a = Math.imul(a ^ c, 16777619)
    b = Math.imul(b ^ c, 3266489917)
  }
  return (
    'https://gros.invalid/asset/' +
    (a >>> 0).toString(16).padStart(8, '0') +
    (b >>> 0).toString(16).padStart(8, '0')
  )
}
/** Canvas provenance stores opaque references, never bearer tokens or private storage addresses. */
export function stripCanvasCredentials(text: string) {
  return text.replace(/https?:\/\/[^\s"'<>\\`]+/g, (url) =>
    /[?&](?:token|access_token|signature|api_key|x-amz-[^=]*|x-goog-[^=]*)=/i.test(
      url
    ) || url.includes('/storage/v1/object/sign/')
      ? canvasAssetIdentity(url)
      : url
  )
}
/** Resolve an actual canvas reference locally, after readback and ownership checks. */
export function restoreCanvasSources<T>(
  value: T,
  sources: readonly string[]
): T {
  const lookup = new Map(
    sources.map((url) => [stripCanvasCredentials(url), url])
  )
  const walk = (item: unknown): unknown => {
    if (typeof item === 'string') return lookup.get(item) ?? item
    if (Array.isArray(item)) return item.map(walk)
    if (item && typeof item === 'object')
      return Object.fromEntries(
        Object.entries(item).map(([k, v]) => [k, walk(v)])
      )
    return item
  }
  return walk(value) as T
}
