/** The owner's colors as the page and the server read them (UI-BRAND-6). */
export const maxColors = 10

/** "1d3b2f", "#1D3B2F" or "#fff" as "#1d3b2f"; null when it is no color. */
export function hexColor(value: string): string | null {
  const v = value.trim().replace(/^#/, '').toLowerCase()
  if (/^[0-9a-f]{6}$/.test(v)) return `#${v}`
  if (/^[0-9a-f]{3}$/.test(v)) return `#${[...v].map((c) => c + c).join('')}`
  return null
}
