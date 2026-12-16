import 'server-only'
import { z } from 'zod'
import type { KlaviyoClient } from './client'

const resourceId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const definition = z.object({ name: z.string(), description: z.string() })
const smsConsent = z.object({
  type: z.literal('profile-marketing-consent'),
  consent: z.object({
    channel: z.literal('sms'),
    can_receive_marketing: z.literal(true),
    consent_status: z.object({ subscription: z.literal('subscribed') })
  })
})

export type KlaviyoSmsDraft = {
  id: string
  revision: number
  title: string
  body: string
  audience: string
}

function identity(draft: KlaviyoSmsDraft) {
  const marker = `GROS SMS ${z.uuid().parse(draft.id)} r${draft.revision}`
  return {
    marker,
    name: `${draft.title.slice(0, 56)} · ${marker}`
  }
}

export async function verifySmsSegment(client: KlaviyoClient, segment: string) {
  const path = `/api/segments/${resourceId.parse(segment)}?fields[segment]=is_active,is_processing,definition`
  const { data } = z
    .object({
      data: z.object({
        type: z.literal('segment'),
        id: resourceId,
        attributes: z.object({
          is_active: z.boolean(),
          is_processing: z.boolean(),
          definition: z
            .object({
              condition_groups: z.array(
                z.object({ conditions: z.array(z.unknown()) })
              )
            })
            .nullable()
        })
      })
    })
    .parse(await client.get(path, 'segments:read'))
  const attributes = data.attributes
  // Klaviyo ANDs groups and ORs conditions within each group.
  return (
    data.id === segment &&
    attributes.is_active &&
    !attributes.is_processing &&
    !!attributes.definition?.condition_groups.some(
      (group) =>
        group.conditions.length > 0 &&
        group.conditions.every(
          (condition) => smsConsent.safeParse(condition).success
        )
    )
  )
}

/** Creates a native campaign draft. The owner reviews recipients and quiet hours in Klaviyo. */
export async function createKlaviyoSmsDraft(
  client: KlaviyoClient,
  draft: KlaviyoSmsDraft
) {
  const { marker, name } = identity(draft)
  const body = z.string().trim().min(1).max(1000).parse(draft.body)
  const audience = resourceId.parse(draft.audience)
  if (/\{[%{]/u.test(body)) throw new Error('SMS copy must be plain text.')
  const response = await client.write(
    'POST',
    '/api/campaigns',
    {
      data: {
        type: 'campaign',
        attributes: {
          definition: { name, description: marker, builder: 'canvas' },
          audiences: [
            { temporary_id: 'sms-audience', included: [audience], excluded: [] }
          ],
          messages: [
            {
              audience_temporary_id: 'sms-audience',
              name: draft.title.slice(0, 120),
              throttling_type: 'FOR_CAMPAIGNS_AND_FLOWS',
              variations: [
                {
                  definition: {
                    details: {
                      channel: 'sms',
                      text_message_type: 'SMS',
                      body,
                      shorten_links: true,
                      add_org_prefix: true,
                      add_opt_out_language: true,
                      message_hierarchy: [
                        { message_format: 'RCS', message: body },
                        { message_format: 'SMS', message: body }
                      ]
                    }
                  }
                }
              ]
            }
          ]
        }
      }
    },
    'campaigns:write'
  )
  return z
    .object({ data: z.object({ type: z.literal('campaign'), id: resourceId }) })
    .parse(response).data.id
}

/** A lost create response is reconciled by exact name and marker, without another POST. */
export async function findKlaviyoSmsDraft(
  client: KlaviyoClient,
  draft: KlaviyoSmsDraft
) {
  const { marker, name } = identity(draft)
  const query = new URLSearchParams({
    filter: `contains(name,"${marker}")`,
    'fields[campaign]': 'definition.name,definition.description'
  })
  const page = z
    .object({
      data: z.array(
        z.object({
          type: z.literal('campaign'),
          id: resourceId,
          attributes: z.object({ definition })
        })
      ),
      links: z.object({ next: z.string().nullish() }).optional()
    })
    .parse(await client.get(`/api/campaigns?${query}`, 'campaigns:read'))
  if (page.links?.next) return null
  const exact = page.data.filter(
    (row) =>
      row.attributes.definition.name === name &&
      row.attributes.definition.description === marker
  )
  return exact.length === 1 ? exact[0]!.id : null
}
