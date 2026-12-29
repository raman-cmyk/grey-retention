import 'server-only'
import { z } from 'zod'
import {
  KlaviyoError,
  type KlaviyoClient,
  type KlaviyoFailureKind
} from './client'
const kid = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
export type SmsReadiness = {
  configured: boolean
  countries: string[]
  complete: boolean
  reason: string | null
  /** Why Klaviyo did not answer, when that is what went wrong. */
  failure?: KlaviyoFailureKind
}
/** Read-only SMS enablement check. Never provisions numbers, enables SMS or changes consent. */
export async function readSmsReadiness(
  client: KlaviyoClient
): Promise<SmsReadiness> {
  try {
    const account = z
      .object({ data: z.array(z.object({ id: kid })).length(1) })
      .parse(
        await client.get(
          '/api/accounts?fields[account]=timezone',
          'accounts:read'
        )
      ).data[0]!
    const config = z
      .object({
        data: z.object({
          id: kid,
          attributes: z.object({
            status: z.enum(['active', 'disabled']),
            org_prefix: z.string(),
            opt_out_language: z.string()
          })
        })
      })
      .parse(
        await client.get(
          `/api/text-messaging-configurations/${account.id}`,
          'sender-config:read'
        )
      )
    if (
      config.data.id !== account.id ||
      config.data.attributes.status !== 'active' ||
      !config.data.attributes.org_prefix.trim() ||
      !config.data.attributes.opt_out_language.trim()
    )
      return {
        configured: false,
        countries: [],
        complete: true,
        reason:
          'Enable SMS with brand identification and opt-out instructions in Klaviyo.'
      }
    let next: string | null =
        '/api/text-messaging-senders?include=text-messaging-sender-registration&page[size]=20',
      pages = 0
    const visited = new Set<string>(),
      countries = new Set<string>()
    while (next && pages++ < 5) {
      if (visited.has(next)) throw new Error('Repeated SMS sender page')
      visited.add(next)
      const url = new URL(next, 'https://a.klaviyo.com')
      if (
        url.origin !== 'https://a.klaviyo.com' ||
        url.pathname !== '/api/text-messaging-senders'
      )
        throw new Error('Unexpected SMS sender page')
      const page = z
        .object({
          data: z.array(
            z.object({
              id: kid,
              attributes: z.object({
                status: z.string(),
                sender_type: z.string().optional(),
                sender_details: z.object({ country: z.string() }),
                sender_identifier: z.string().nullable().optional()
              }),
              relationships: z
                .object({
                  'text-messaging-sender-registration': z
                    .object({ data: z.object({ id: kid }).nullable() })
                    .optional()
                })
                .optional()
            })
          ),
          included: z
            .array(
              z.object({
                type: z.literal('text-messaging-sender-registration'),
                id: kid,
                attributes: z.object({ status: z.string() })
              })
            )
            .default([]),
          links: z.object({ next: z.string().nullable().optional() }).optional()
        })
        .parse(
          await client.get(url.pathname + url.search, 'sender-config:read')
        )
      for (const sender of page.data) {
        const registration =
          sender.relationships?.['text-messaging-sender-registration']?.data?.id
        // Klaviyo registers toll-free numbers; another kind of sender can be
        // active with a registration of null (FLOW-115). One that is there
        // must be approved, and one Klaviyo does not speak of is not known.
        const none =
          sender.relationships?.['text-messaging-sender-registration']?.data ===
            null &&
          ['alpha', 'long_code', 'short_code', 'vanity_short_code'].includes(
            sender.attributes.sender_type ?? ''
          )
        if (
          sender.attributes.status === 'active' &&
          sender.attributes.sender_identifier &&
          (none ||
            page.included.some(
              (r) => r.id === registration && r.attributes.status === 'approved'
            ))
        )
          countries.add(sender.attributes.sender_details.country.toUpperCase())
      }
      next = page.links?.next ?? null
    }
    if (next) throw new Error('Incomplete SMS sender pages')
    return {
      configured: countries.size > 0,
      countries: [...countries].sort(),
      complete: true,
      reason: countries.size
        ? null
        : 'Klaviyo has no active sender with approved carrier registration.'
    }
  } catch (e) {
    const reason =
      e instanceof KlaviyoError && e.kind === 'missing_scope'
        ? 'Reconnect Klaviyo with sender-config:read to verify SMS readiness.'
        : e instanceof KlaviyoError &&
            e.kind === 'rejected' &&
            e.details.status === 404
          ? 'SMS is not configured in this Klaviyo account.'
          : 'SMS sender readiness could not be verified completely.'
    return {
      configured: false,
      countries: [],
      complete: false,
      reason,
      ...(e instanceof KlaviyoError ? { failure: e.kind } : {})
    }
  }
}
