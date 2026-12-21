import 'server-only'
import { z } from 'zod'
import { createClient } from '@/lib/supabase/server'
import type { ClientRequestContext } from '@/features/auth/domain/types'
import { htmlToText } from '@/features/email/generation/html'
import { campaignCopyFields } from './campaign-sections'
import { ownReferenceCampaign } from './campaign-store'

const questions = {
  shorten: 'Suggest shorter copy for this campaign draft.',
  product: 'Help me choose another verified product for this campaign draft.',
  button: 'Suggest a clearer call to action for this campaign draft.'
} as const

export async function referenceCampaignQuestion(
  context: ClientRequestContext,
  rawId: unknown,
  rawQuestion: unknown
) {
  const id = z.uuid().safeParse(rawId)
  const question = z
    .enum(['shorten', 'product', 'button'])
    .safeParse(rawQuestion)
  if (!id.success) return undefined
  const db = await createClient()
  if (!db) return undefined
  try {
    const row = await ownReferenceCampaign(
      db,
      context.tenantId,
      context.userId,
      id.data
    )
    if (!row.draft) return undefined
    const request = question.success
      ? questions[question.data]
      : 'Suggest improvements to this campaign draft.'
    const subject = row.edits?.subject ?? row.draft.subject
    const savedCopy = new Map(
      row.edits?.copy?.map(({ position, text }) => [position, text])
    )
    const copy = savedCopy.size
      ? campaignCopyFields(row.draft.html)
          .map(({ position, text }) => savedCopy.get(position) ?? text)
          .join(' ')
      : htmlToText(row.draft.html).replace(/\s+/g, ' ').trim()
    return Array.from(`${request}\nSubject: ${subject}\nExcerpt: ${copy}`)
      .slice(0, 500)
      .join('')
  } catch {
    return undefined
  }
}
