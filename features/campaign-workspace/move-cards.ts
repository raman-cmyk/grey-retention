import { localDateTime } from '@/lib/local-time'
import type { CampaignCard } from './contracts'
import type { CampaignMove } from './move-store'

type Move = Pick<
  CampaignMove,
  'card_id' | 'kind' | 'state' | 'day' | 'to_at' | 'updated_at'
>
/** A Klaviyo read this close to a move may have started before it. */
const overlapMs = 60_000

/**
 * CAMP-MOVE-001: the days the owner chose, on the cards. A move Klaviyo is
 * still doing always shows. After it, Klaviyo's next read is the truth for a
 * campaign that GROS has no row of its own for.
 */
export function applyMoves(
  cards: CampaignCard[],
  moves: readonly Move[],
  options: { timezone: string; syncedAt: string | null }
) {
  const byCard = new Map(moves.map((m) => [m.card_id, m]))
  const newerThanKlaviyo = (move: Move) =>
    !options.syncedAt ||
    Date.parse(move.updated_at) > Date.parse(options.syncedAt) - overlapMs
  for (const card of cards) {
    const move = byCard.get(card.id)
    if (!move || card.state === 'sent') continue
    const at = move.to_at ? localDateTime(move.to_at, options.timezone) : null
    const place = () => {
      card.date = at?.slice(0, 10) ?? move.day
      if (at) card.time = at.slice(11, 16)
    }
    if (move.state === 'reverting' || move.state === 'scheduling') {
      place()
      card.state = 'working'
      card.statusLabel = 'Moving in Klaviyo'
      card.moving = true
      card.move = undefined
      card.removal = undefined
    } else if (move.state === 'placed') {
      // Scheduled since then: that date counts.
      if (
        card.move &&
        !card.move.live &&
        ['plan', 'build'].includes(card.move.kind)
      )
        place()
    } else if (
      move.kind === 'provider' &&
      card.state === 'scheduled' &&
      newerThanKlaviyo(move)
    ) {
      if (move.state === 'moved') place()
      else {
        // A stopped move left it as a draft, or its answer was lost.
        card.state = 'failed'
        card.statusLabel = 'Check it in Klaviyo'
        card.move = undefined
      }
    } else if (
      move.state === 'stopped' &&
      move.kind !== 'provider' &&
      card.move?.kind === 'provider' &&
      newerThanKlaviyo(move)
    ) {
      // GROS's own row is a draft again; the last Klaviyo read is older.
      place()
      card.state = 'ready'
      card.move = { kind: move.kind, live: false }
    }
  }
}
