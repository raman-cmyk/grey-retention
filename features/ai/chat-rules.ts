import type { z } from 'zod'

/** Said in the instructions of every chat, next to its own rules. */
export const chatRules = `Before you answer, read the whole message, the conversation and the data, and work out what the owner wants to have at the end. Do or answer every part of the message, in their order.
Use what the data and the conversation already show instead of asking for it. Ask only when you cannot go on without something only the owner knows, and never ask again what was answered. When the owner leaves the choice to you, choose, and say why in a few words. Never answer only with what you will do next.`

/** A `check` from the shape an answer must have. For the model, never a log. */
export const fits =
  (shape: z.ZodType) =>
  (content: unknown): string | null => {
    const read = shape.safeParse(content)
    return read.success
      ? null
      : read.error.issues
          .slice(0, 5)
          .map(
            (i) =>
              `${i.path.map(String).join('.') || 'the whole answer'}: ${i.message.slice(0, 200)}`
          )
          .join('; ')
  }
