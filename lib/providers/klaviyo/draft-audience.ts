import 'server-only'
import { z } from 'zod'
import { KlaviyoError, type KlaviyoClient } from './client'
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
/**
 * Everyone a campaign goes to and leaves out. Throws when any part of its
 * audience is missing or unreadable, so nobody left out is dropped silently.
 */
export async function readWholeAudience(
  client: KlaviyoClient,
  campaign: string
) {
  const campaignId = id.parse(campaign)
  const answer = z
    .object({
      data: z.object({
        id: z.literal(campaignId),
        relationships: z.object({
          'campaign-audiences': z.object({
            data: z.array(z.object({ id })).min(1)
          })
        })
      }),
      included: z.array(z.unknown())
    })
    .safeParse(
      await client.get(
        `/api/campaigns/${campaignId}?fields[campaign]=definition.name&include=campaign-audiences&fields[campaign-audience]=definition.included,definition.excluded`,
        'campaigns:read'
      )
    )
  const unreadable = () =>
    new KlaviyoError('invalid_response', { endpoint: '/api/campaigns/' })
  if (!answer.success) throw unreadable()
  const records = answer.data.included.flatMap((raw) => {
    const r = z
      .object({
        type: z.literal('campaign-audience'),
        id,
        attributes: z.object({
          definition: z.object({
            included: z.array(id).min(1),
            excluded: z.array(id)
          })
        })
      })
      .safeParse(raw)
    return r.success ? [r.data] : []
  })
  const own = answer.data.data.relationships['campaign-audiences'].data.map(
    (ref) => records.find((r) => r.id === ref.id)?.attributes.definition
  )
  if (own.some((d) => !d)) throw unreadable()
  return {
    included: [...new Set(own.flatMap((d) => d!.included))],
    excluded: [...new Set(own.flatMap((d) => d!.excluded))]
  }
}

/** A subject/HTML fingerprint does not detect audience edits in Klaviyo. */
export async function assertDraftAudience(
  client: KlaviyoClient,
  campaign: string,
  message: string,
  audience: string,
  excluded: readonly string[] = []
) {
  const campaignId = id.parse(campaign),
    messageId = id.parse(message),
    audienceId = id.parse(audience)
  const result = z
    .object({
      data: z.object({
        type: z.literal('campaign'),
        id,
        relationships: z.object({
          'campaign-audiences': z.object({
            data: z.array(z.object({ id })).length(1)
          }),
          'campaign-messages': z.object({
            data: z.array(z.object({ id })).length(1)
          })
        })
      }),
      included: z.array(z.unknown())
    })
    .parse(
      await client.get(
        `/api/campaigns/${campaignId}?fields[campaign]=definition.name&include=campaign-audiences,campaign-messages&fields[campaign-audience]=definition.included,definition.excluded&fields[campaign-message]=definition.name`,
        'campaigns:read'
      )
    )
  const ref = result.data.relationships['campaign-audiences'].data[0]!.id
  const definitions = result.included
    .map((raw) =>
      z
        .object({
          type: z.literal('campaign-audience'),
          id,
          attributes: z.object({
            definition: z.object({
              included: z.array(id).length(1),
              excluded: z.array(id)
            })
          })
        })
        .safeParse(raw)
    )
    .filter((r) => r.success && r.data.id === ref)
  if (
    result.data.id !== campaignId ||
    result.data.relationships['campaign-messages'].data[0]!.id !== messageId ||
    definitions.length !== 1 ||
    !definitions[0]!.success ||
    definitions[0]!.data.attributes.definition.included[0] !== audienceId ||
    excluded.some(
      (excludedId) =>
        !definitions[0]!.success ||
        !definitions[0]!.data.attributes.definition.excluded.includes(
          excludedId
        )
    )
  )
    throw new Error(
      'The audience or campaign structure changed in Klaviyo. Review the current draft before scheduling.'
    )
}
