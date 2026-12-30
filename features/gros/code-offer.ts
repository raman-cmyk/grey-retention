import { z } from 'zod'
import { parseCode, parseExpiry } from '@/features/offers/fields'

/**
 * GROS-SMART-002: a discount code the owner names in the chat, offered as
 * one button under the reply. The model only says what it heard. Code
 * checks that the owner wrote the code and the percent himself, as a percent
 * and in the same message or the one next to it, so nothing invented is ever
 * offered. His click runs the same command as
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

/** "Percent" as store owners write it, also in a few other languages. */
const percentWords =
  'percent|per cent|percentage|pct|prozent|procent|procenten|pour ?cent|por ?ciento|por ?cento|per ?cento|yüzde|процент\\p{L}*|प्रतिशत'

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
  // 15%, -15 %, %15 or 15 percent; not SPRING15, $15, 1.15% or "15 emails".
  const number = `(?<![\\w.,])(?<!\\w-)0*${percent}`
  const named = new RegExp(
    `${number}\\s*-?(?:%|(?:${percentWords})(?!\\p{L}))|%\\s?0*${percent}(?![\\w%]|[.,]\\d)`,
    'iu'
  )
  const his = said.messages.map((m) => ({
    spelled: m.match(new RegExp(`(?<![\\w-])${code}(?![\\w-])`, 'gi')) ?? [],
    percent: named.test(m)
  }))
  // Together in one message (the newest one), else said right after each other.
  const together = his.findLast((m) => m.percent && m.spelled.length)
  const spelled = together
    ? together.spelled
    : his.flatMap((m, i) =>
        his[i - 1]?.percent || his[i + 1]?.percent ? m.spelled : []
      )
  // His own spelling: a store can tell SPRING15 from spring15.
  const written = [...new Set(spelled)]
  const own =
    written.length === 1
      ? written[0]
      : written.find((w) => w === heard.code.trim())
  return own ? { code: own, percent, expires } : null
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
