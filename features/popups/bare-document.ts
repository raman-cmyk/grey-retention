import { popupRuntime } from './runtime'

const runtimeTag = `<script>${popupRuntime}</script>`
const runtimeMark = '<!--gros:runtime-->'

/**
 * POP-LIB-050: a library of dozens of pictures sends the popup script once
 * (in the page's own code) instead of once per picture. `bareDocument` puts
 * it back, byte for byte, so the frame's own rule still accepts it.
 */
export const slimDocument = (document: string) =>
  document.replace(runtimeTag, () => runtimeMark)

/** The whole document again, with its script back in place. */
export const fullDocument = (document: string) =>
  document.replace(runtimeMark, () => runtimeTag)

/**
 * POP-UX-201: a popup's frame document without the dark page behind it, so
 * the popup itself sits on a card. For pictures only, never what goes live.
 */
export function bareDocument(document: string) {
  const full = fullDocument(document)
  const style =
    '<style>.gros-root .gros-backdrop{background:transparent!important}</style>'
  return full.includes('</head>')
    ? full.replace('</head>', () => `${style}</head>`)
    : `${style}${full}`
}
