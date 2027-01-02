import {
  trapField,
  websiteMessageSchema
} from '@/features/new-clients/website-message'
import { saveWebsiteMessage } from '@/features/new-clients/store'
import { emailAdmins, emailSoon } from '@/features/gros-emails/send'
import { connection } from '@/features/popups/public'
import { clientIp } from '@/features/popups/route-helpers'
import { logger } from '@/lib/logger'

/** The largest form this takes, in bytes. */
const maxBody = 64_000
const answer = (status: number, body: object) =>
  Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })

/**
 * ONB-CLIENT-001: the website's Contact and Book a demo forms. Public: it
 * saves one checked message for the admins, and says only if it was saved.
 */
export async function POST(request: Request) {
  // Only GROS's own pages send here; a browser names the site it is on.
  const from = request.headers.get('sec-fetch-site')
  if (from && from !== 'same-origin') return answer(403, { saved: false })
  const body = await request.text().catch(() => null)
  if (body === null || body.length > maxBody)
    return answer(400, { saved: false })
  const form = Object.fromEntries(new URLSearchParams(body))
  // A robot is told it worked, so it does not try another way.
  if (form[trapField]) {
    logger.warn('Website message from a robot not saved')
    return answer(200, { saved: true })
  }
  const message = websiteMessageSchema.safeParse(form)
  if (!message.success) return answer(400, { saved: false })
  const saved = await saveWebsiteMessage(
    message.data,
    connection(clientIp(request), new Date())
  )
  if (saved === 'saved')
    emailSoon(() =>
      emailAdmins({
        from: message.data.kind,
        who: message.data.name,
        email: message.data.email,
        message: message.data.message
      })
    )
  if (saved === 'busy') return answer(429, { saved: false })
  return saved === 'saved'
    ? answer(200, { saved: true })
    : answer(503, { saved: false })
}
