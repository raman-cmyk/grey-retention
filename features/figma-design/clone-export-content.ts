import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
const clean = (s: string) => s.normalize('NFKC').replace(/\s+/g, ' ').trim()
/** Check actual DOM text and link attributes, including words retained in graphic-slice alt text. */
export function checkCloneExportContent(
  html: string,
  input: {
    texts: { id: string; text: string; live: boolean }[]
    links: string[]
  }
) {
  const document = parse(html),
    live = new Map<string, string>(),
    links = new Set<string>(),
    accessible: string[] = [],
    duplicates: string[] = []
  const text = (n: T.Node): string =>
    n.nodeName === '#text'
      ? (n as T.TextNode).value
      : 'childNodes' in n
        ? n.childNodes.map(text).join('')
        : ''
  const walk = (n: T.Node) => {
    if ('tagName' in n) {
      if (['script', 'style', 'template'].includes(n.tagName)) return
      const attr = (name: string) =>
          n.attrs.find((a) => a.name === name)?.value,
        id = attr('data-gros-live'),
        alt = attr('alt'),
        href = attr('href')
      if (id) {
        if (live.has(id)) duplicates.push(id)
        live.set(id, clean(text(n)))
      }
      if (alt) accessible.push(alt)
      if (href) links.add(href)
      if (n.tagName === 'br') accessible.push(' ')
    }
    if (n.nodeName === '#text') accessible.push((n as T.TextNode).value)
    if ('childNodes' in n) for (const c of n.childNodes) walk(c)
  }
  walk(document)
  const all = clean(accessible.join(' ')),
    problems: string[] = []
  for (const t of input.texts) {
    if (t.live && live.get(t.id) !== clean(t.text))
      problems.push('Live native text is missing or changed: ' + t.id)
    else if (!t.live && !all.includes(clean(t.text)))
      problems.push(
        'Native artwork text is absent from accessible export: ' + t.id
      )
  }
  for (const id of live.keys())
    if (!input.texts.some((t) => t.id === id))
      problems.push('Unbound live text block: ' + id)
  for (const id of duplicates) problems.push('Duplicate live text block: ' + id)
  for (const link of input.links)
    if (!links.has(link))
      problems.push('An actual native link is missing from the export')
  for (const link of links)
    if (!input.links.includes(link))
      problems.push('The export contains a link absent from the native design')
  return problems
}
