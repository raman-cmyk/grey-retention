import type { Route } from 'next'
import {
  audienceContext,
  type AudienceIntent
} from '@/features/audiences/campaign-intent'
import { z } from 'zod'
import { findPlaybook } from './playbooks'
import { monthChatWords } from './plan-approval'

/** Any sequence in the library, by id (older links may use its name). */
export const sequencePurpose = z
  .string()
  .max(80)
  .transform((value) => findPlaybook(value)?.id)
  .pipe(z.string())
export const creationMode = z.enum(['sequence', 'single', 'month'])
export type CampaignOpening = {
  mode: z.infer<typeof creationMode>
  date: string
  chat?: string
  purpose?: string
  reference?: string
  audience?: AudienceIntent
  setup?: string
  gallery?: true
  /** Opened from a holiday on the calendar: the one on `date`. */
  holiday?: true
}

export function stealCampaignHref(reference: string): Route {
  return `/plan?${new URLSearchParams({ mode: 'single', reference })}` as Route
}

export function openingQuery(opening: CampaignOpening) {
  const q = new URLSearchParams({ mode: opening.mode, date: opening.date })
  if (opening.purpose) q.set('purpose', opening.purpose)
  if (opening.reference) q.set('reference', opening.reference)
  if (opening.audience) q.set('audience', opening.audience.key)
  if (opening.setup) q.set('setup', opening.setup)
  if (opening.gallery) q.set('gallery', '1')
  if (opening.holiday) q.set('holiday', '1')
  return q.toString()
}

export function openingContext(opening: CampaignOpening) {
  if (opening.mode === 'month')
    return `${monthChatWords}${opening.date.slice(0, 7)} using my store’s calendar and brand facts.`
  return `${opening.mode === 'sequence' ? `Help me plan a ${findPlaybook(opening.purpose)?.name ?? 'launch'} campaign sequence. Ask me to confirm the launch date.` : `Help me with one email for ${opening.date}. It is one email, so never return or save a calendar or a schedule. First understand what it is for. Then ask only for what that email still needs, one short set of choices at a time, and wait for my answers: who gets it, and the products and the offer when it sells something. An apology, a delay or a thank-you needs no product and no offer. Do not choose a theme, product, discount or code for me. Say “Designed email”, never email_design.`}${opening.reference ? ` My chosen authorized reference is ${opening.reference}. Read its layout with the inspiration tool and adapt the design to our brand.` : ''}${audienceContext(opening.audience)}`
}
