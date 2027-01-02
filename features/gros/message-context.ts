export const contextMark = '⟦GROS context⟧'
const separator = `\n\n${contextMark}\n`
export const questionLimit = 5000

/** The existing turn RPC stores one string. Keep the human message first,
 * and carry bounded workflow context through durable retries and history. */
export function packQuestion(message: string, context?: string) {
  const available = questionLimit - message.length - separator.length
  const extra = context?.slice(0, Math.max(0, available)).trim()
  return extra ? message + separator + extra : message
}

export function unpackQuestion(body: string) {
  const start = body.lastIndexOf(separator)
  return start < 0
    ? { message: body, context: undefined }
    : {
        message: body.slice(0, start),
        context: body.slice(start + separator.length)
      }
}

export function questionTitle(title: string) {
  // Old and new titles come from the first 80 characters of the DB message.
  const start = title.lastIndexOf('\n\n⟦')
  return start < 0 ? title.trimEnd() : title.slice(0, start)
}
