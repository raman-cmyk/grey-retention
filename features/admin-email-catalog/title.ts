/** A readable name for an upload: its headline, else a tidied file name.
 * Collected files are named Brand__Subject-words__1a2b3c4d.jpg. */
export function catalogTitle(row: {
  title: string
  labels: { headline: string } | null
}) {
  const headline = row.labels?.headline.trim()
  if (headline) return headline
  const name = row.title.replace(/\.(?:eml|html?|txt|png|jpe?g|webp|pdf)$/i, '')
  const subject = /^.+?__(.+)__[0-9a-f]{8}$/i.exec(name)?.[1]
  return subject?.replace(/[-_]+/g, ' ').trim() || name || row.title
}
