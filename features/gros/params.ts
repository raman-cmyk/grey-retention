import { z } from 'zod'

/** The `chat` address parameter: a chat id, or nothing. */
export function validChatId(value: unknown) {
  return z.uuid().safeParse(value).success ? (value as string) : undefined
}

/**
 * The `before` address parameter: the message number the page of older
 * messages ends before (messages are read 100 at a time), or nothing.
 */
export function validMessageCursor(value: unknown) {
  const parsed = z.coerce
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER)
    .safeParse(value)
  return parsed.success ? parsed.data : undefined
}

/**
 * The `ask` address parameter: a question another screen fills in for the
 * owner (an Ask GROS button). It only fills the box; the owner sends it.
 */
export function validDraft(value: unknown) {
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  return text && Array.from(text).length <= 500 ? text : undefined
}
