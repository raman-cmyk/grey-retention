/**
 * POP-UX-201: a popup's frame document without the dark page behind it, so
 * the popup itself sits on a card. For pictures only, never what goes live.
 */
export function bareDocument(document: string) {
  const style =
    '<style>.gros-root .gros-backdrop{background:transparent!important}</style>'
  return document.includes('</head>')
    ? document.replace('</head>', () => `${style}</head>`)
    : `${style}${document}`
}
