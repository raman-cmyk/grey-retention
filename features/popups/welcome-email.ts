import type { TriggeredFlow } from '@/lib/providers/klaviyo/popup-setup'
import { offerInline, type PopupContent } from './content'
import { anyCodeByEmail } from './groups'
import { escapeAttr as escapeHtml } from './escape'

/**
 * POP-AUTO-102 (owner decisions 2 and the review follow-up): the popup's
 * welcome email. GROS makes it in the store's Klaviyo as a draft flow on
 * the popup's list, for the popup's current code, when the owner clicks
 * "Make the welcome email" on the Ready screen. Only the owner turns it on.
 * Until GROS's flow for the current code is on, a popup that would send
 * its code by email shows the code on screen instead; when he turns it on,
 * the live popup switches to "Check your inbox". A flow of the store's own
 * on the list never counts: GROS cannot know it sends this code.
 */

export type WelcomeState =
  /** GROS's flow for this list and code is on in Klaviyo. */
  | { state: 'live'; name: string; flowId: string }
  /** GROS made it as a draft (or it was turned off): the owner turns it on. */
  | { state: 'draft'; name: string; flowId: string }
  /** GROS's flow for this list was found off in Klaviyo. */
  | { state: 'off'; name: string; flowId: string }
  /** GROS's welcome email sends an earlier code: it needs a new one. */
  | { state: 'needs_update'; oldCode: string }
  /** Only the store's own flows are on this list. */
  | { state: 'other'; name: string; live: boolean }
  /** No welcome email yet: GROS can make one. */
  | { state: 'missing' }
  /** GROS is making it right now. */
  | { state: 'creating' }
  /** GROS tried to make it and Klaviyo did not (plain words). */
  | { state: 'failed'; note: string }
  /** Klaviyo could not be read (plain words). */
  | { state: 'unknown'; note: string }

/** The store's own flows on the list (not GROS's), for the welcome line. */
export function welcomeFromFlows(
  flows: readonly TriggeredFlow[],
  ourName: string
): WelcomeState {
  const usable = flows.filter((f) => !f.archived && f.name !== ourName)
  const live = usable.find((f) => f.status === 'live')
  if (live) return { state: 'other', name: live.name, live: true }
  const off = usable[0]
  if (off) return { state: 'other', name: off.name, live: false }
  return { state: 'missing' }
}

/** Does the welcome email send this popup's current code now? */
export const welcomeSendsCode = (w: WelcomeState | null | undefined) =>
  w?.state === 'live'

/**
 * The popup as visitors get it: a popup that sends its code by email does
 * so only while GROS's welcome email for its list and code is on; until
 * then it shows the code on screen. The owner's own choice is kept in the
 * popup (this is only what goes live).
 */
export function withDelivery(
  content: PopupContent,
  emailOn: boolean
): PopupContent {
  // Another group's code counts too: it is never promised by an email that
  // does not go out.
  if (emailOn || !anyCodeByEmail(content)) return content
  return { ...content, success: { showCode: true } }
}

export type WelcomeEmail = {
  brandName: string
  code: string
  /** What the code gives, as saved: "15% off", "Free lip balm". */
  offer: string
  /** What it is not valid on, as the owner confirmed it. */
  terms?: string | null
  /** The brand's main colour and the text on it (already safe hex). */
  primary: string
  onPrimary: string
  /** The store's website, for the button (https only). */
  shopUrl: string | null
}

/**
 * What each visitor was promised, as profile properties GROS sets with the
 * sign-up (POP-OFFER-202). One welcome email serves every shopper: it sends
 * the visitor's own offer, and the new visitor's when there is none.
 */
export const offerProperty = 'GROS offer'
export const codeProperty = 'GROS code'
const theirOffer = `person|lookup:'${offerProperty}'`
const theirCode = `person|lookup:'${codeProperty}'`

/** HTML-escaped, with Klaviyo's template braces made plain text too. */
const plain = (v: string) =>
  escapeHtml(v).replace(/\{/g, '&#123;').replace(/\}/g, '&#125;')

const hex = (v: string, fallback: string) =>
  /^#[0-9a-f]{6}$/i.test(v) ? v : fallback

/**
 * The email's HTML: one short message with the code and a button to the
 * store. Klaviyo's own unsubscribe link and the store's address (required
 * in marketing email) are Klaviyo tags it fills in.
 */
export function welcomeEmailHtml(
  e: WelcomeEmail,
  /** The footer the owner chose for every email, drawn; none: a plain line. */
  footer?: string | null
): string {
  const brand = plain(e.brandName.trim() || 'our store')
  const code = plain(e.code)
  const primary = hex(e.primary, '#14401f')
  const onPrimary = hex(e.onPrimary, '#ffffff')
  const shop =
    e.shopUrl && /^https:\/\/[^\s"'<>]+$/.test(e.shopUrl)
      ? plain(e.shopUrl)
      : null
  const terms = e.terms ? ` ${plain(e.terms)}` : ''
  /** One offer; `only` shows the code only to a visitor who has one. */
  const offerBlock = (offer: string, shown: string, only?: string) => {
    const box = `
<p style="margin:0 0 24px;font-size:28px;font-weight:bold;letter-spacing:2px;padding:14px 18px;border:2px dashed ${primary};border-radius:8px;text-align:center;">${shown}</p>
<p style="margin:0 0 24px;font-size:15px;">Enter it at checkout.${terms}</p>
`
    return `
<h1 style="margin:0 0 20px;font-size:24px;line-height:1.3;">Here is your ${offer}</h1>${
      only
        ? `{% if ${only} %}${box}{% else %}
<p style="margin:0 0 24px;font-size:15px;">No code needed.${terms}</p>
{% endif %}`
        : box
    }`
  }
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your code</title></head>
<body style="margin:0;padding:0;background:#f4f5f2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f2;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;"><tr><td style="padding:32px 28px;font-family:Arial,Helvetica,sans-serif;color:#1d211c;">
<p style="margin:0 0 8px;font-size:15px;">Thanks for joining ${brand}.</p>
{% if ${theirOffer} %}${offerBlock(`{{ ${theirOffer} }}`, `{{ ${theirCode} }}`, theirCode)}{% else %}${offerBlock(plain(offerInline(e.offer)), code)}{% endif %}
${shop ? `<p style="margin:0;"><a href="${shop}" style="display:inline-block;background:${primary};color:${onPrimary};text-decoration:none;padding:12px 22px;border-radius:999px;font-size:15px;font-weight:bold;">Shop now</a></p>` : ''}
</td></tr></table>
${footer ? `<div style="max-width:520px;margin:20px auto 0;">${footer}</div>` : `<p style="margin:20px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7068;">{{ organization.name }} · {{ organization.full_address }}<br><a href="{% unsubscribe_url %}" style="color:#6b7068;">Unsubscribe</a></p>`}
</td></tr></table>
</body></html>`
}

/** The plain-text part of the same email. */
export function welcomeEmailText(e: WelcomeEmail): string {
  const brand = (e.brandName.trim() || 'our store').replace(/[{}]/g, '')
  return [
    `Thanks for joining ${brand}.`,
    '',
    `{% if ${theirOffer} %}Here is your {{ ${theirOffer} }}{% if ${theirCode} %}. Your code: {{ ${theirCode} }}. Enter it at checkout.{% else %}. No code needed.{% endif %}{% else %}Here is your ${offerInline(e.offer).replace(/[{}]/g, '')}. Your code: ${e.code}. Enter it at checkout.{% endif %}`,
    ...(e.terms ? [e.terms.replace(/[{}]/g, '')] : []),
    ...(e.shopUrl ? ['', `Shop now: ${e.shopUrl}`] : []),
    '',
    '{{ organization.name }} · {{ organization.full_address }}',
    'Unsubscribe: {% unsubscribe_url %}'
  ].join('\n')
}
