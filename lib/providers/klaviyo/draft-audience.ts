import 'server-only'
import { z } from 'zod'
import type { KlaviyoClient } from './client'
const id = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
/** A subject/HTML fingerprint does not detect audience edits in Klaviyo. */
export async function assertDraftAudience(
  client: KlaviyoClient,
  campaign: string,
  message: string,
  audience: string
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
    definitions[0]!.data.attributes.definition.included[0] !== audienceId
  )
    throw new Error(
      'The audience or campaign structure changed in Klaviyo. Review the current draft before scheduling.'
    )
}
