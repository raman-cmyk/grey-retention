import type { CampaignCard } from '@/features/campaign-workspace/contracts'
import type { AutopilotItem } from './contracts'

/** A campaign that is neither out nor on its way, so GROS asks about it. */
const isDraft = (card: CampaignCard) =>
  card.channel !== 'sms' &&
  card.klaviyoStatus !== 'cancelled' &&
  !card.moving &&
  !card.removalPending &&
  ['draft', 'ready', 'failed'].includes(card.state)

/** The drafts the owner has not answered for: the next days first. */
export function waitingDrafts(
  cards: readonly CampaignCard[],
  items: readonly Pick<AutopilotItem, 'card_id'>[],
  today: string
) {
  const answered = new Set(items.map((i) => i.card_id))
  const order = (c: CampaignCard) => (!c.date ? 1 : c.date >= today ? 0 : 2)
  return cards
    .filter((c) => isDraft(c) && !answered.has(c.id))
    .sort(
      (a, b) =>
        order(a) - order(b) || (a.date ?? '').localeCompare(b.date ?? '')
    )
}

/** Why a draft cannot go out as it is; null: it can be called final. */
export function notFinalYet(card: CampaignCard, today: string): string | null {
  if (card.klaviyoStatus)
    return 'This draft lives only in Klaviyo, so I cannot send it from here. Keep the idea and I make it.'
  const build = card.href.startsWith('/plan/email/')
  if (
    card.state === 'failed' ||
    (!card.html && !card.text) ||
    !(build || card.referenceCampaign)
  )
    return 'This is not a finished email yet. Keep the idea and I finish it.'
  // Only a design made from a setup knows its audience.
  if (card.referenceCampaign && !card.setupTitle)
    return 'This draft has no audience yet. Keep the idea and I finish it.'
  if (!card.date || card.date <= today)
    return card.move
      ? 'Its day has passed. Give it a new day first.'
      : 'Its day has passed. Keep the idea and I make it new.'
  return null
}
