import type {
  CampaignMessage,
  MessageBody
} from '@/lib/providers/klaviyo/history'
import { discoverOffers } from '@/features/plan/offers/discovery'
import { offerImageDescriptions } from '@/features/competitors/inspiration/offers'
import { readPage } from '../site/pages'
import type { FindingInput } from '../findings'
import type { SentEmail } from './facts'

/** Reuse already-read templates; never attribute an edited template to a send. */
export function historyOfferFindings(
  sent: readonly SentEmail[],
  messages: readonly CampaignMessage[],
  bodies: readonly MessageBody[],
  currency?: string
): FindingInput[] {
  const templates = new Map(bodies.map((b) => [b.templateId, b]))
  const ids = new Map(messages.map((m) => [m.id, m.templateId]))
  return sent
    .flatMap((email) => {
      const template = templates.get(ids.get(email.id) ?? '')
      const unchanged =
        template?.updated &&
        Date.parse(template.updated) <= Date.parse(email.sentAt)
      const content =
        unchanged && !template.truncated
          ? [
              readPage(template.html, 'https://email.invalid/', 'home').text,
              template.text,
              ...offerImageDescriptions(template.html)
            ]
              .filter(Boolean)
              .join('\n')
          : ''
      return discoverOffers(
        [email.subject, email.preview, content].filter(Boolean).join('\n'),
        currency
      ).map((o) => ({
        topic: 'promotion' as const,
        statement: o.terms,
        value: o.value,
        evidence: { ref: `klaviyo:campaign:${email.id}` },
        confidence: 1
      }))
    })
    .slice(0, 300)
}
