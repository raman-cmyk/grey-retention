import { z } from 'zod'
import {
  campaignCopyPosition,
  campaignCopyText,
  type CampaignEdits
} from './campaign-contract'

const revisionChange = z.discriminatedUnion('target', [
  z.strictObject({
    target: z.literal('subject'),
    position: z.null(),
    text: campaignCopyText.max(120)
  }),
  z.strictObject({
    target: z.literal('preview'),
    position: z.null(),
    text: campaignCopyText.max(200)
  }),
  z.strictObject({
    target: z.literal('line'),
    position: campaignCopyPosition,
    text: campaignCopyText
  })
])

export const draftRevisionSchema = z.strictObject({
  reply: z.string().trim().min(1).max(600),
  changes: z.array(revisionChange).max(80),
  next: z.enum(['products', 'section']).nullable()
})
export type DraftRevision = z.infer<typeof draftRevisionSchema>

export function applyDraftRevision(
  edits: CampaignEdits,
  revision: DraftRevision
) {
  const next = { ...edits }
  const copy = new Map(edits.copy?.map((edit) => [edit.position, edit]))
  for (const change of revision.changes) {
    if (change.target === 'line')
      copy.set(change.position, {
        position: change.position,
        text: change.text
      })
    else next[change.target] = change.text
  }
  if (copy.size)
    next.copy = [...copy.values()].sort((a, b) => a.position - b.position)
  return next
}
