import { z } from 'zod'

/**
 * FLOW-EDIT-002: one test email to the owner, sent by Klaviyo from a
 * template (Klaviyo's Create Template Preview Send Job, revision
 * 2026-10-15). It goes to one typed address, never to a list or a profile.
 */
export const previewSendPath = '/api/template-preview-send-jobs'

const templateId = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)
const recipient = z.email().max(254)

export const previewSendBody = (template: string, to: string) => ({
  data: {
    type: 'template-preview-send-job',
    attributes: { recipients: [recipient.parse(to)] },
    relationships: {
      template: { data: { type: 'template', id: templateId.parse(template) } }
    }
  }
})
