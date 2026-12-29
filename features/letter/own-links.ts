/**
 * An email address, or a web address: written out, with a page, or only the
 * name of a site with a usual ending ("mysurvey.com").
 */
export const webAddress =
  /\b[\w.+-]+@(?:[a-z0-9-]+\.)+[a-z]{2,}\b|\b(?:https?:\/\/|www\.)[^\s<>"'()[\]{}]+|\b(?:[a-z0-9-]+\.)+[a-z]{2,}\/[^\s<>"'()[\]{}]+|\b(?:[a-z0-9-]+\.)+(?:com|net|org|co|io|shop|store|me|app|link|page|site|us|uk|eu|ca|au|de|fr|in)\b/gi
/** GROS-ASK-004: the pages the owner names in his message (a survey, a map). */
export function ownLinksIn(message = '') {
  return [
    ...new Set(
      (message.match(webAddress) ?? []).flatMap((found) => {
        if (!/^https?:/i.test(found) && /^[^/]+@/.test(found))
          return [`mailto:${found}`]
        try {
          const url = new URL(
            `https://${found.replace(/^https?:\/\//i, '').replace(/[.,;:!?]+$/, '')}`
          )
          return url.username || url.password ? [] : [url.href]
        } catch {
          return []
        }
      })
    )
  ].slice(0, 2)
}
