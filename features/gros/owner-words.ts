import 'server-only'
import type { SupabaseClient } from '@supabase/supabase-js'
import { addDays } from '@/features/campaign-workspace/playbooks'
import { statedTimes } from '@/features/copy-qa/check'
import { localDateTime } from '@/lib/local-time'
import type { Database } from '@/lib/supabase/database.types'
import { readAnswer } from './answer'
import { unpackQuestion } from './message-context'

const days = 'sunday monday tuesday wednesday thursday friday saturday'.split(
  ' '
)
const written = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })

/**
 * The dates behind "tomorrow", "this Friday" and "next Friday" (the Friday of
 * next week, as GROS reads it), counted from the day he wrote it.
 */
export const relativeDates = (text: string, today: string) =>
  relativeDays(text, today).map(written)

/** The same days as YYYY-MM-DD. */
export function relativeDays(text: string, today: string) {
  const now = new Date(`${today}T12:00:00Z`).getUTCDay()
  const found = [
    ...text.matchAll(
      /\b(next\s+)?(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b(\s+next\s+week\b)?(?!,?\s+(?:the\s+)?(?:\d|jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec))/gi
    )
  ].map((m) => {
    const day = days.indexOf(m[2]!.toLowerCase())
    return m[1] || m[3]
      ? // Weeks start on Monday.
        addDays(today, 7 - ((now + 6) % 7) + ((day + 6) % 7))
      : addDays(today, (day - now + 7) % 7)
  })
  if (/\btomorrow\b/i.test(text)) found.push(addDays(today, 1))
  if (/\b(today|tonight)\b/i.test(text)) found.push(today)
  return [...new Set(found)]
}

const arrival =
  /\b(?:arriv\w*|deliver\w*|takes?|taking|comes?|reach(?:es)?|ships?|shipped|shipping)\b[^.!?\n]{0,60}/gi
const unsure =
  /\b(?:is it|are they|if|whether|when|maybe|not|never)\b|n['’]t\b/i

/**
 * When orders arrive, only as he states it: the words from "arrive", "take" or
 * "deliver" to the day. A send date, a count, a question or a "not" is no
 * delivery date.
 */
export function statedDelivery(text: string, today: string) {
  if (!/\b(orders?|deliver\w*|shipping|parcels?|packages?)\b/i.test(text))
    return ''
  const parts = text
    .split(/(?<=[.!?])\s+|\n+/)
    .filter((sentence) => !sentence.trim().endsWith('?'))
    .flatMap((sentence) =>
      [...sentence.matchAll(arrival)].flatMap((m) => {
        const words = m[0].split(/\b(?:send|sent|and|but|write|email)\b/i)[0]!
        const around = sentence.slice(Math.max(0, m.index - 25), m.index)
        return statedTimes(words).size && !unsure.test(around + words)
          ? [words.trim()]
          : []
      })
    )
  return parts.length
    ? ['Orders:', ...parts, ...relativeDates(parts.join('. '), today)].join(' ')
    : ''
}

/**
 * GROS-ASK-002: what the person who confirmed this work wrote about orders in
 * its conversation. Only this may let a draft name a delivery date the brand
 * facts do not have. Empty when it can't be read: then the facts decide.
 */
export async function ownerDeliveryWords(
  db: SupabaseClient<Database>,
  tenant: string,
  work: string
) {
  const item = await db
    .from('gros_work_items')
    .select('conversation_id,confirmed_by')
    .eq('tenant_id', tenant)
    .eq('id', work)
    .maybeSingle()
  if (!item.data?.confirmed_by) return ''
  const [zone, said] = await Promise.all([
    db.from('tenants').select('timezone').eq('id', tenant).maybeSingle(),
    db
      .from('chat_messages')
      .select('body,created_at')
      .eq('tenant_id', tenant)
      .eq('conversation_id', item.data.conversation_id)
      .eq('actor_id', item.data.confirmed_by)
      .eq('role', 'user')
      .order('created_at', { ascending: false })
      .limit(20)
  ])
  const timezone = zone.data?.timezone || 'UTC'
  // The latest delivery day he gave is what counts now.
  for (const { body, created_at } of said.data ?? []) {
    const words = statedDelivery(
      unpackQuestion(body).message,
      localDateTime(created_at, timezone).slice(0, 10)
    )
    if (words) return words
  }
  return ''
}

/**
 * GROS-SMART-002: what the person who asks typed in this chat, the latest
 * last. A teammate's messages in a shared chat are not his, and neither is a
 * follow-up GROS suggested and he only clicked. Empty when it can't be read.
 */
export async function hisMessages(
  db: SupabaseClient<Database>,
  turn: { tenant: string; chat: string; actor: string }
) {
  const said = await db
    .from('chat_messages')
    .select('role,actor_id,body')
    .eq('tenant_id', turn.tenant)
    .eq('conversation_id', turn.chat)
    .order('message_index', { ascending: false })
    .limit(16)
  const rows = said.data ?? []
  const suggested = new Set(
    rows.flatMap((m) =>
      m.role === 'user'
        ? []
        : (readAnswer(m.body)?.followUps ?? []).map((text) => text.trim())
    )
  )
  return rows
    .filter((m) => m.role === 'user' && m.actor_id === turn.actor)
    .map((m) => unpackQuestion(m.body).message)
    .filter((text) => !suggested.has(text.trim()))
    .reverse()
}
