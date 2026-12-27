import {
  brandFooterHtml,
  withoutFooter,
  withoutFooterMarks,
  type BrandFooter
} from '@/features/brand-footer/render'
import type { BlockBrand } from '@/features/blocks/brand'
import type { DesignIssue } from './contracts'

/**
 * GROS adds the footer to every Claude design, so all of a store's emails end
 * the same way: the one the owner chose, or the simple one before he chose.
 * Claude designs the email above it.
 */
const plain: BlockBrand = {
  name: '',
  site: '',
  font: 'Arial',
  ink: '#121212',
  background: '#ffffff',
  accent: '#121212',
  dark: '#121212'
}

export function withGrosFooter(
  html: string,
  chosen?: { brand: BlockBrand; footer: BrandFooter } | null
) {
  const email = withoutFooterMarks(html)
  const footer = brandFooterHtml(
    chosen?.brand ?? plain,
    chosen?.footer ?? { style: 'simple', socials: [] },
    'klaviyo'
  )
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
      withoutFooter(html)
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
