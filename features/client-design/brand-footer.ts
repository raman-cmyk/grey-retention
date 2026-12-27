import { footerHtml } from '@/features/blocks/klaviyo-tags'
import type { DesignIssue } from './contracts'

/**
 * GROS adds the footer to every Claude design, so all of a store's emails end
 * the same way. Claude designs the email above it. The markers let a revised
 * draft drop the old copy before the footer is added again.
 */
const start = '<!--gros-footer-->'
const end = '<!--/gros-footer-->'
const marked = new RegExp(`${start}[\\s\\S]*?${end}`, 'g')

const footer = `${start}<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#f3f3f3" style="background-color:#f3f3f3;padding:24px 24px 32px"><p style="margin:0;font-family:Arial,Helvetica,sans-serif;font-size:12px;line-height:1.6;color:#555555;text-align:center">${footerHtml('klaviyo', '')}</p></td></tr></table>${end}`

export function withGrosFooter(html: string) {
  const email = html.replace(marked, '')
  const close = email.toLowerCase().lastIndexOf('</body>')
  return close < 0
    ? email + footer
    : email.slice(0, close) + footer + email.slice(close)
}

/** A second footer Claude wrote itself. A "view in browser" link on its own is
 * fine: many emails carry one at the top. */
export function ownFooterIssues(html: string): DesignIssue[] {
  const found =
    /\{%\s*(?:unsubscribe|manage_preferences)\b[^%]*%\}|\{\{\s*organization\.full_address\s*\}\}/.exec(
      html.replace(marked, '')
    )
  return found
    ? [
        {
          check: 'footer',
          message:
            'Remove the footer you designed. GROS adds the store’s own footer to every email.',
          found: found[0],
          allowed: 'End the email with the last section before the footer.'
        }
      ]
    : []
}
