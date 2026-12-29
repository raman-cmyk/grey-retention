import { z } from 'zod'
import { parseCode, parseExpiry } from '@/features/offers/fields'

/**
 * GROS-SMART-002: a discount code the owner names in the chat, offered as
 * one button under the reply. The model only says what it heard. Code
 * checks that the owner wrote the code and the percent himself, so nothing
 * invented is ever offered. His click runs the same command as
 * Settings, Campaign rules, which checks his role, the code and the date again.
 */
export const codeHeard = z
  .object({
    code: z.string().max(80),
    percent: z.number(),
    /** yyyy-mm-dd, the last day it works; null when he named none. */
    expires: z.string().max(40).nullable()
  })
  .nullable()
export type CodeHeard = z.infer<typeof codeHeard>

export const codeOfferSchema = z.object({
  code: z.string().regex(/^[A-Za-z0-9_-]{3,40}$/),
  percent: z.number().int().min(1).max(100),
  expires: z.iso.date().nullable()
})
export type CodeOffer = z.infer<typeof codeOfferSchema>

/** What the model heard as a button to show; null when it does not hold. */
export function codeOffer(
  heard: CodeHeard | undefined,
  said: {
    /** The owner's messages in this conversation, the latest last. */
    messages: readonly string[]
    /** Today in the store's timezone, yyyy-mm-dd. */
    today: string
  }
): CodeOffer | null {
  const code = parseCode(heard?.code ?? null)
  if (!heard || !code) return null
  const { percent, expires } = heard
  if (!Number.isInteger(percent) || percent < 1 || percent > 100) return null
  if (expires !== null && (!parseExpiry(expires) || expires < said.today))
    return null
  const his = said.messages.toReversed()
  // His own spelling: a store can tell SPRING15 from spring15.
  const written = his
    .map((m) => m.match(new RegExp(`(?<![\\w-])${code}(?![\\w-])`, 'i'))?.[0])
    .find(Boolean)
  // 15%, -15%, 15 percent; not the 15 inside SPRING15, VIP-15 or 2015.
  const named = new RegExp(
    `(?<![\\w.,])(?<!\\w-)0*${percent}(?![\\w-]|[.,]\\d)`
  )
  if (!written || !his.some((m) => named.test(m))) return null
  return { code: written, percent, expires }
}

/** The button's words say all that is saved. */
export function codeOfferLabel({ code, percent, expires }: CodeOffer) {
  const until = expires
    ? `until ${new Intl.DateTimeFormat('en-GB', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'UTC'
      }).format(new Date(`${expires}T00:00:00Z`))}`
    : 'no end date'
  return `Save ${code}: ${percent}% off, ${until}`
}
