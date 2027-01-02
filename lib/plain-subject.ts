/**
 * A subject as a reader sees it, without Klaviyo's own code: in
 * `{% if first_name %}{{ first_name }}, {% endif %}here's to you` nobody is
 * named, so it reads "Here's to you". An `else` part or a default stays.
 */
export function plainSubject(subject: string) {
  const plain = subject
    .replace(
      /\{%-?\s*if\b[^{}]{0,300}%\}(.*?)\{%-?\s*endif\s*-?%\}/gis,
      (_, inside: string) =>
        /\{%-?\s*else\s*-?%\}(.*)$/is.exec(inside)?.[1] ??
        (/\{\{|\{%/.test(inside) ? '' : inside)
    )
    .replace(
      /\{\{[^{}]{0,300}\}\}/g,
      (tag) => /\|\s*default:\s*(['"])(.*?)\1/i.exec(tag)?.[2] ?? ''
    )
    .replace(/\{%[^{}]{0,300}%\}/g, '')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.!?])/g, '$1')
    .replace(/^[\s,.!:;-]+/, '')
    .trim()
  if (!plain) return 'Email without a subject'
  // Code stood in front of the first word.
  return plain === subject.trim() || !/^\s*\{/.test(subject)
    ? plain
    : plain.charAt(0).toUpperCase() + plain.slice(1)
}

/**
 * A name for a list. Some campaigns carry their whole brief as their name,
 * such as "New Year skin: Focus on keeping it simple…"; the part before the
 * first stop is the name then.
 */
export function shortTitle(subject: string, max = 64) {
  const plain = plainSubject(subject)
  if (plain.length <= max) return plain
  const first = /^(.{8,}?)[:.!?](?:\s|$)/.exec(plain)?.[1]
  if (first && first.length <= max) return first
  const cut = plain.slice(0, max)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 20 ? cut.lastIndexOf(' ') : max).replace(/[\s,;:.-]+$/, '')}…`
}
