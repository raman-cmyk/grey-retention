import type { PackEmail } from '@/features/design-packs/model'
import { messagesOf, pickLooks } from './recipes'
import type { FlowTemplate } from './templates'

/**
 * PACK-001: the pack's email each message of a template is laid out from,
 * null for a text. It is the choice Build makes.
 */
export function packPictures(
  template: FlowTemplate,
  emails: PackEmail[]
): (PackEmail | null)[] {
  const byId = new Map(emails.map((email) => [email.id, email]))
  const looks = pickLooks(template.kind, emails)
  return messagesOf(template.kind, template.texts).map(({ email }) =>
    email === null ? null : (byId.get(looks?.[email] ?? '') ?? null)
  )
}
