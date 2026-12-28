/** Where uploaded logos are kept, and the address an email loads one from. */
export const brandLogoBucket = 'brand-logos'
export const brandLogoUrl = (origin: string, id: string) =>
  `${origin}/api/brand/logo/${id}`

/** The stored file of a logo this app serves, or null for any other address. */
export function brandLogoFile(origin: string, url: string): string | null {
  const start = brandLogoUrl(origin, '')
  const id = url.startsWith(start) ? url.slice(start.length) : ''
  return /^[0-9a-f-]{36}$/.test(id) ? `${id}.png` : null
}
