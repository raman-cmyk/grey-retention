import {
  audienceContext,
  type AudienceIntent
} from '@/features/audiences/campaign-intent'
import { z } from 'zod'

export const sequences = [
  {
    title: 'Product drop',
    stages: ['Build anticipation', 'The reveal', 'Last chance']
  },
  { title: 'Restock', stages: ['Heads up', 'Back in stock', 'Selling fast'] },
  {
    title: 'Collection launch',
    stages: ['Tell the story', 'Meet the collection', 'Find your favourite']
  },
  {
    title: 'Sale or event',
    stages: ['Early access', 'Doors open', 'Final reminder']
  }
] as const

export const sequencePurpose = z.enum([
  'Product drop',
  'Restock',
  'Collection launch',
  'Sale or event'
])
export const creationMode = z.enum(['sequence', 'single'])
export type CampaignOpening = {
  mode: z.infer<typeof creationMode>
  date: string
  chat?: string
  purpose?: z.infer<typeof sequencePurpose>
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
  return `${opening.mode === 'sequence' ? `Help me plan a ${opening.purpose ?? 'launch'} campaign sequence. Ask me to confirm the launch date.` : `Help me plan one campaign for ${opening.date}.`}${opening.reference ? ` My chosen authorized reference is ${opening.reference}. Read its layout with the inspiration tool and adapt the design to our brand.` : ''}${audienceContext(opening.audience)}`
}
