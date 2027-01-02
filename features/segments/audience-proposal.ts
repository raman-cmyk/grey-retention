import { z } from 'zod'
import { segmentDefinition } from './rules'

/** Saved only on this campaign setup, never advertised as a Klaviyo segment. */
export const audienceProposal = z
  .object({
    words: z.string().trim().min(3).max(500),
    segment: segmentDefinition
  })
  .strict()
export type AudienceProposal = z.infer<typeof audienceProposal>
export const proposedAudienceId = 'gros:proposed-audience'

/** Conditions are shown from the checked rules, never from an estimated name. */
export function audienceSentence(who: string[], not: string[]) {
  return `I'll target people who ${who.join(' and ')}${not.length ? ` and exclude anyone who ${not.join(' or ')}` : ''}.`
}

/** A proposal is a local choice for this setup, never a global audience. */
export function campaignAudienceOptions(
  list: readonly { id: string; label: string }[],
  input: { audience: string; audienceProposal?: AudienceProposal }
) {
  return input.audienceProposal
    ? [
        {
          id: input.audience,
          label: `${input.audienceProposal.segment.name} (proposed)`
        },
        ...list.filter((a) => a.id !== input.audience)
      ]
    : list
}
