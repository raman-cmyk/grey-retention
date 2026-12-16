import { z } from 'zod'
const font = z.object({
  family: z.string().min(1).max(100),
  weight: z.int().min(100).max(900),
  italic: z.boolean()
})
const webSafe = new Set([
  'Arial',
  'Helvetica',
  'Verdana',
  'Tahoma',
  'Trebuchet MS',
  'Georgia',
  'Times New Roman',
  'Courier New'
])
/** Fixed public font adapter. Private email words and customer identifiers are never sent to the font service. */
export async function cloneExportFontCss(
  raw: { family: string; weight: number; italic: boolean }[],
  fetcher: typeof fetch = fetch
) {
  const fonts = z.array(font).max(100).parse(raw),
    families = [...new Set(fonts.map((f) => f.family))],
    sheets = []
  for (const family of families) {
    if (webSafe.has(family)) continue
    const styles = fonts.filter((f) => f.family === family),
      italic = styles.some((f) => f.italic),
      values = [
        ...new Set(
          styles.map((f) =>
            italic ? `${f.italic ? 1 : 0},${f.weight}` : String(f.weight)
          )
        )
      ].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })),
      url = new URL('https://fonts.googleapis.com/css2')
    url.searchParams.set(
      'family',
      family + (italic ? ':ital,wght@' : ':wght@') + values.join(';')
    )
    url.searchParams.set('display', 'swap')
    const response = await fetcher(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(15000)
    })
    if (
      !response.ok ||
      !response.headers.get('content-type')?.includes('text/css')
    )
      throw Error('clone_export_brand_font_unavailable')
    const reader = response.body?.getReader()
    if (!reader) throw Error('clone_export_font_css_missing')
    let bytes = 0,
      css = ''
    const decoder = new TextDecoder()
    try {
      for (;;) {
        const next = await reader.read()
        if (next.done) break
        bytes += next.value.length
        if (bytes > 30000) throw Error('clone_export_font_css_limit')
        css += decoder.decode(next.value, { stream: true })
      }
      css += decoder.decode()
    } finally {
      await reader.cancel()
    }
    if (
      /<|@import|javascript:/i.test(css) ||
      css
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/@font-face\s*\{[^{}]*\}/g, '')
        .trim()
    )
      throw Error('clone_export_font_css_invalid')
    const urls = [...css.matchAll(/url\(\s*['"]?([^)'"\s]+)['"]?\s*\)/g)].map(
      (m) => m[1]
    )
    if (
      !urls.length ||
      urls.some((s) => {
        const u = new URL(s)
        return (
          u.protocol !== 'https:' ||
          u.hostname !== 'fonts.gstatic.com' ||
          !!u.username ||
          !!u.password
        )
      })
    )
      throw Error('clone_export_font_origin_invalid')
    sheets.push(css)
  }
  return sheets.join('\n')
}
