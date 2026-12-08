/** HTML escaping for the popup compiler and renderer (POP-001). */
export function escapeText(s: string) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}
export function escapeAttr(s: string) {
  return escapeText(s).replace(/"/g, '&quot;').replace(/'/g, '&#39;')
}
