/** POP-FROM-001: reading a pasted link, without opening anything. */

/** "brand.com/popup" and "http://…" become https; anything else is refused. */
export function cleanLink(input: string): string | null {
  const text = input.trim()
  if (!text || text.length > 2000 || /\s/.test(text)) return null
  try {
    const url = new URL(
      /^https?:\/\//i.test(text)
        ? text.replace(/^http:/i, 'https:')
        : `https://${text}`
    )
    if (url.protocol !== 'https:' || url.username || url.password) return null
    return url.hostname.includes('.') ? url.toString() : null
  } catch {
    return null
  }
}

const entities: Record<string, string> = {
  amp: '&',
  quot: '"',
  apos: "'",
  '#39': "'",
  '#x27': "'",
  '#x2f': '/',
  '#47': '/'
}
const decode = (value: string) =>
  value.replace(
    /&(amp|quot|apos|#39|#x27|#x2f|#47);/gi,
    (_, e: string) => entities[e.toLowerCase()]!
  )

const named = new Set([
  'og:image',
  'og:image:url',
  'og:image:secure_url',
  'twitter:image',
  'twitter:image:src'
])

/**
 * The pictures a page names for sharing (what a gallery, a pin or a design
 * shot shows of itself), in order, each once.
 */
export function pagePictures(html: string, base: string): string[] {
  const out: string[] = []
  for (const [tag] of html.slice(0, 1_500_000).matchAll(/<meta\b[^<>]*>/gi)) {
    const attribute = (name: string) => {
      const m = new RegExp(
        `\\s${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`,
        'i'
      ).exec(tag)
      return m ? decode(m[1] ?? m[2] ?? m[3] ?? '').trim() : ''
    }
    const name = (attribute('property') || attribute('name')).toLowerCase()
    if (!named.has(name)) continue
    try {
      const url = cleanLink(new URL(attribute('content'), base).toString())
      if (url && !out.includes(url)) out.push(url)
    } catch {
      // A broken address is no picture.
    }
  }
  return out
}
