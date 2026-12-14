import {
  audienceContext,
  type AudienceIntent
} from '@/features/audiences/campaign-intent'
import { z } from 'zod'
import { findPlaybook } from './playbooks'

/** Any sequence in the library, by id (older links may use its name). */
export const sequencePurpose = z
  .string()
  .max(80)
  .transform((value) => findPlaybook(value)?.id)
  .pipe(z.string())
export const creationMode = z.enum(['sequence', 'single'])
export type CampaignOpening = {
  mode: z.infer<typeof creationMode>
  date: string
  chat?: string
  purpose?: string
  reference?: string
  audience?: AudienceIntent
}

export function openingQuery(opening: CampaignOpening) {
  const q = new URLSearchParams({ mode: opening.mode, date: opening.date })
  if (opening.purpose) q.set('purpose', opening.purpose)
  if (opening.reference) q.set('reference', opening.reference)
  if (opening.audience) q.set('audience', opening.audience.key)
  return q.toString()
}

export function openingContext(opening: CampaignOpening) {
  return `${opening.mode === 'sequence' ? `Help me plan a ${findPlaybook(opening.purpose)?.name ?? 'launch'} campaign sequence. Ask me to confirm the launch date.` : `Help me plan one campaign for ${opening.date}.`}${opening.reference ? ` My chosen authorized reference is ${opening.reference}. Read its layout with the inspiration tool and adapt the design to our brand.` : ''}${audienceContext(opening.audience)}`
}
