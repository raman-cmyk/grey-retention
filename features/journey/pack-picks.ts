import type { PackEmail } from '@/features/design-packs/model'
import { pickLooks } from './recipes'
import type { FlowTemplate, TemplateGroup } from './templates'

/** Library email types that suit each kind of planned flow, best first. */
const typesFor: Record<TemplateGroup, string[]> = {
  welcome: ['welcome', 'story'],
  browse: ['browse_abandonment', 'abandoned_cart'],
  cart: ['abandoned_cart', 'abandoned_checkout'],
  checkout: ['abandoned_checkout', 'abandoned_cart'],
  order: ['post_purchase', 'review_request', 'cross_sell', 'order_update'],
  reorder: ['replenishment', 'post_purchase', 'back_in_stock'],
  subscription: ['service', 'account', 'replenishment'],
  winback: ['winback', 'sunset', 'price_drop']
}

/**
 * PACK-001: the pack's email each message of a template is laid out from,
 * null for a text. For a flow GROS can build this is the choice Build makes.
 */
export function packPictures(
  template: FlowTemplate,
  emails: PackEmail[]
): (PackEmail | null)[] {
  if (!emails.length) return template.messages.map(() => null)
  const byId = new Map(emails.map((email) => [email.id, email]))
  let order: PackEmail[]
  if (template.kind)
    order = (pickLooks(template.kind, emails) ?? []).map((id) => byId.get(id)!)
  else {
    const types = typesFor[template.group]
    const fit = (email: PackEmail) => {
      const at = types.indexOf(email.emailType)
      return at < 0 ? types.length : at
    }
    // Sorting keeps the admin's own order between equals.
    order = [...emails].sort((a, b) => fit(a) - fit(b))
  }
  let n = 0
  return template.messages.map((message) =>
    message.channel === 'email' ? (order[n++ % order.length] ?? null) : null
  )
}
