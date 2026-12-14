import type { TriggeredFlow } from '@/lib/providers/klaviyo/popup-setup'
import { escapeAttr as escapeHtml } from './escape'

/**
 * POP-AUTO-102 (owner decision 2): the popup's welcome email. When the
 * popup sends its code by email, a Klaviyo flow triggered by the popup's
 * list must send it. GROS reads the flows the list triggers; when there is
 * none it makes a draft one (this email, plain and on-brand), and the owner
 * turns it on with one click. GROS never turns a flow on by itself.
 */

export type WelcomeState =
  /** A live flow on this list sends the welcome email. */
  | { state: 'live'; name: string; ours: boolean }
  /** GROS made it as a draft: the owner turns it on. */
  | { state: 'draft'; name: string; flowId: string }
  /** The store's own flow on this list is not on. */
  | { state: 'off'; name: string }
  /** No flow yet: GROS makes the draft when the owner goes live. */
  | { state: 'missing' }
  /** GROS tried to make it and Klaviyo did not (plain words). */
  | { state: 'failed'; note: string }
  /** Klaviyo could not be read (plain words). */
  | { state: 'unknown'; note: string }

/** What a list's flows mean for the welcome email. */
export function welcomeFromFlows(
  flows: readonly TriggeredFlow[]
): WelcomeState {
  const usable = flows.filter((f) => !f.archived)
  const live = usable.find((f) => f.status === 'live')
  if (live) return { state: 'live', name: live.name, ours: false }
  const off = usable[0]
  if (off) return { state: 'off', name: off.name }
  return { state: 'missing' }
}

export type WelcomeEmail = {
  brandName: string
  code: string
  percent: number
  /** The brand's main colour and the text on it (already safe hex). */
  primary: string
  onPrimary: string
  /** The store's website, for the button (https only). */
  shopUrl: string | null
}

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
export function welcomeEmailHtml(e: WelcomeEmail): string {
  const brand = plain(e.brandName.trim() || 'our store')
  const code = plain(e.code)
  const primary = hex(e.primary, '#14401f')
  const onPrimary = hex(e.onPrimary, '#ffffff')
  const shop =
    e.shopUrl && /^https:\/\/[^\s"'<>]+$/.test(e.shopUrl)
      ? plain(e.shopUrl)
      : null
  return `<!doctype html>
<html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Your code</title></head>
<body style="margin:0;padding:0;background:#f4f5f2;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f4f5f2;"><tr><td align="center" style="padding:32px 16px;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border-radius:12px;"><tr><td style="padding:32px 28px;font-family:Arial,Helvetica,sans-serif;color:#1d211c;">
<p style="margin:0 0 8px;font-size:15px;">Thanks for joining ${brand}.</p>
<h1 style="margin:0 0 20px;font-size:24px;line-height:1.3;">Here is your ${e.percent}% off code</h1>
<p style="margin:0 0 24px;font-size:28px;font-weight:bold;letter-spacing:2px;padding:14px 18px;border:2px dashed ${primary};border-radius:8px;text-align:center;">${code}</p>
<p style="margin:0 0 24px;font-size:15px;">Enter it at checkout.</p>
${shop ? `<p style="margin:0;"><a href="${shop}" style="display:inline-block;background:${primary};color:${onPrimary};text-decoration:none;padding:12px 22px;border-radius:999px;font-size:15px;font-weight:bold;">Shop now</a></p>` : ''}
</td></tr></table>
<p style="margin:20px 0 0;font-family:Arial,Helvetica,sans-serif;font-size:12px;color:#6b7068;">{{ organization.name }} · {{ organization.full_address }}<br><a href="{% unsubscribe_url %}" style="color:#6b7068;">Unsubscribe</a></p>
</td></tr></table>
</body></html>`
}

/** The plain-text part of the same email. */
export function welcomeEmailText(e: WelcomeEmail): string {
  const brand = (e.brandName.trim() || 'our store').replace(/[{}]/g, '')
  return [
    `Thanks for joining ${brand}.`,
    '',
    `Here is your ${e.percent}% off code: ${e.code}`,
    'Enter it at checkout.',
    ...(e.shopUrl ? ['', `Shop now: ${e.shopUrl}`] : []),
    '',
    '{{ organization.name }} · {{ organization.full_address }}',
    'Unsubscribe: {% unsubscribe_url %}'
  ].join('\n')
}
