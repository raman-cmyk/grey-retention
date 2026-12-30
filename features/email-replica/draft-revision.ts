import { z } from 'zod'
import {
  campaignCopyPosition,
  campaignCopyText,
  type CampaignEdits,
  type CampaignPictureEdit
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
  next: z.enum(['products', 'section', 'picture']).nullable()
})
type ModelRevision = z.infer<typeof draftRevisionSchema>
/** What the chat shows. `picture` is GROS's own next step, never his. */
export type DraftRevision = Omit<ModelRevision, 'next'> & {
  next: Exclude<ModelRevision['next'], 'picture'>
  pictures?: CampaignPictureEdit[]
}

/**
 * The model's answer, read kindly: one part that does not fit (a line that is
 * not there, a text that is too long) is left out and the rest still counts.
 * Null only when there is no answer to show.
 */
export function readDraftRevision(
  content: unknown,
  positions: ReadonlySet<number>
): ModelRevision | null {
  const answer = z
    .object({
      reply: z.string().trim().min(1),
      changes: z.array(z.unknown()).catch([]),
      next: draftRevisionSchema.shape.next.catch(null)
    })
    .safeParse(content).data
  if (!answer) return null
  const changes = answer.changes.flatMap((item) => {
    const raw = z
      .object({ target: z.string(), position: z.unknown(), text: z.unknown() })
      .partial({ position: true })
      .safeParse(item).data
    const change = revisionChange.safeParse(
      raw && raw.target !== 'line' ? { ...raw, position: null } : raw
    ).data
    return change &&
      (change.target !== 'line' || positions.has(change.position))
      ? [change]
      : []
  })
  // Words that promise a change with nothing to apply would mislead him.
  if (answer.changes.length && !changes.length && !answer.next) return null
  return {
    reply: answer.reply.slice(0, 600).trim(),
    changes: changes.slice(0, 80),
    next: answer.next
  }
}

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
  if (revision.pictures?.length) {
    const images = new Map(edits.images?.map((edit) => [edit.position, edit]))
    for (const picture of revision.pictures)
      images.set(picture.position, picture)
    next.images = [...images.values()].sort((a, b) => a.position - b.position)
  }
  return next
}
