import { parse, serialize, type DefaultTreeAdapterTypes as T } from 'parse5'

/** An opaque sandbox: original email CSS, HTTPS pictures and fonts only. */
export const originalPreviewPolicy =
  "default-src 'none'; script-src 'none'; style-src 'unsafe-inline'; img-src https: data:; font-src https: data:; connect-src 'none'; frame-src 'none'; object-src 'none'; form-action 'none'; base-uri 'none'; sandbox"

const blocked = new Set([
  'script',
  'iframe',
  'frame',
  'frameset',
  'object',
  'embed',
  'applet',
  'base',
  'meta',
  'link',
  'template',
  'input',
  'textarea',
  'select',
  'button',
  'audio',
  'video',
  'source',
  'svg',
  'math'
])
const renamed: Record<string, string> = { form: 'div', noscript: 'div' }
const picture = (value: string) => {
  if (/^data:image\/(?:png|jpeg|gif|webp);base64,[a-z0-9+/=\s]+$/i.test(value))
    return true
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !url.username && !url.password
  } catch {
    return false
  }
}

/**
 * Derived display only; the archived original stays unchanged. No rebuilding
 * or image downloads. Preserve the email's tables, CSS and image addresses,
 * while removing navigation (including unsubscribe), forms and active code.
 * Only use as srcDoc of an empty-sandbox iframe, never as application HTML.
 */
export function originalPreviewHtml(html: string) {
  const document = parse(html, { scriptingEnabled: false })
  const stack: [T.ParentNode, number][] = [[document, 0]]
  while (stack.length) {
    const [parent, depth] = stack.pop()!
    if (depth >= 200) {
      parent.childNodes = []
      continue
    }
    parent.childNodes = parent.childNodes.filter((node) => {
      if (node.nodeName === '#comment') return false
      if (!('tagName' in node)) return true
      const el = node as T.Element
      if (
        el.namespaceURI !== 'http://www.w3.org/1999/xhtml' ||
        blocked.has(el.tagName)
      )
        return false
      if (Object.hasOwn(renamed, el.tagName))
        el.nodeName = el.tagName = renamed[el.tagName]
      el.attrs = el.attrs.filter((attr) => {
        if (attr.namespace || /^on/i.test(attr.name)) return false
        if (
          [
            'href',
            'srcdoc',
            'srcset',
            'ping',
            'action',
            'formaction',
            'target',
            'download',
            'autofocus',
            'contenteditable'
          ].includes(attr.name)
        )
          return false
        if (attr.name === 'src')
          return el.tagName === 'img' && picture(attr.value.trim())
        if (attr.name === 'background') return picture(attr.value.trim())
        return true
      })
      if (el.tagName === 'img')
        el.attrs.push({ name: 'referrerpolicy', value: 'no-referrer' })
      stack.push([el, depth + 1])
      return true
    })
  }
  // Put the policy before any source CSS or picture can be parsed.
  const head = document.childNodes
    .flatMap((n) => ('childNodes' in n ? n.childNodes : []))
    .find((n) => 'tagName' in n && n.tagName === 'head') as T.Element
  const meta = (attrs: T.Element['attrs']): T.Element => ({
    nodeName: 'meta',
    tagName: 'meta',
    namespaceURI: head.namespaceURI,
    attrs,
    parentNode: head,
    childNodes: []
  })
  head.childNodes.unshift(
    meta([
      { name: 'http-equiv', value: 'Content-Security-Policy' },
      { name: 'content', value: originalPreviewPolicy }
    ]),
    meta([
      { name: 'name', value: 'referrer' },
      { name: 'content', value: 'no-referrer' }
    ]),
    meta([{ name: 'charset', value: 'utf-8' }])
  )
  return serialize(document)
}
