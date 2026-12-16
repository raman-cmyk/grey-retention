import {
  audienceContext,
  type AudienceIntent
} from '@/features/audiences/campaign-intent'
import { formatLabel } from './contracts'
import {
  intensities,
  type DatedTouchpoint,
  type Intensity,
  type Playbook
} from './playbooks'

/**
 * Turns the owner's sequence choices into the message GROS receives. GROS
 * still reads the brand, products, offers and audiences itself; this fixes the
 * shape (dates, formats, order and chosen references) so it does not have to
 * ask for them again.
 */
export function sequenceBrief({
  playbook,
  intensity,
  anchorDate,
  touchpoints,
  references,
  holidays,
  audience
}: {
  playbook: Playbook
  intensity: Intensity
  anchorDate: string
  touchpoints: DatedTouchpoint[]
  references: Record<number, string | undefined>
  holidays: string[]
  audience?: AudienceIntent
}) {
  const level = intensities.find((i) => i.id === intensity)?.name ?? intensity
  const live = touchpoints
    .map((tp, i) => ({ tp, ref: references[i] }))
    .filter(({ tp }) => !tp.past && !tp.needsNonOpeners)
  const lines = live.map(({ tp, ref }, n) => {
    const reference =
      tp.channel === 'email_design'
        ? ref
          ? ` Reference: ${ref}.`
          : ' Reference: GROS picks one from the library.'
        : ''
    return `${n + 1}. ${tp.date} · ${formatLabel[tp.channel]} · ${tp.title}: ${tp.goal}${reference}`
  })
  const skipped = touchpoints.filter((tp) => tp.past).length
  const followUps = touchpoints.filter((tp) => !tp.past && tp.needsNonOpeners)
  return [
    `Set up a ${playbook.name} sequence with me in this conversation. Intensity: ${level}. ${playbook.anchor}: ${anchorDate}.`,
    `Touchpoints (${live.length}):`,
    ...lines,
    skipped
      ? `${skipped} earlier touchpoint${skipped === 1 ? ' was' : 's were'} skipped because the date has passed.`
      : '',
    followUps.length
      ? 'Set up follow-ups to non-openers in Klaviyo after the original sends. Leave them out of this draft batch.'
      : '',
    `Saved calendar opportunities: ${holidays.join('; ') || 'Read the holiday calendar tool.'}`,
    'Investigate our real brand, products, approved offers, competitor/library emails, existing sends and audiences. Keep these dates, formats and order. For each chosen reference, read its layout with the inspiration tool and adapt the design to our brand. Ask only for what you still need, such as the exact product, offer or audience, then save the plan as a campaignUi plan card and create the work. No scheduling or sending.' +
      audienceContext(audience)
  ]
    .filter(Boolean)
    .join('\n')
}
