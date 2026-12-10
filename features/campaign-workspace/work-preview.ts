import { workProposalSchema } from '@/features/gros/work-contract'
import { z } from 'zod'
import { htmlToText } from '@/features/email/generation/html'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'
import type { CampaignFormat } from './contracts'
import { previewFooterTags } from '@/features/email/blocks/klaviyo-tags'

/** Only known HTML fields; never execute a model's arbitrary JSON or Markdown. */
function htmlField(value: unknown, depth = 0): string | null {
  if (!value || typeof value !== 'object' || depth > 8) return null
  const row = value as Record<string, unknown>
  for (const key of ['html', 'html_body'])
    if (typeof row[key] === 'string' && row[key].length <= 200000)
      return row[key]
  for (const child of Object.values(row)) {
    const found = htmlField(child, depth + 1)
    if (found) return found
  }
  return null
}
export function workPreview(value: unknown) {
  const parsed = workProposalSchema.safeParse(value)
  if (!parsed.success) return null
  const p = parsed.data
  if (!['email', 'campaign'].includes(p.kind)) return null
  let html: string | null = null
  for (const step of p.steps) {
    if (
      ![
        'create_email_template',
        'create_or_update_dnd_email_template'
      ].includes(step.tool)
    )
      continue
    try {
      html = htmlField(JSON.parse(step.argumentsJson))
    } catch {
      /* unavailable preview */
    }
    if (html) break
  }
  html ??= /```html\s*\n([\s\S]*?)```/i.exec(p.content)?.[1] ?? null
  const format = /^Format:\s*(SMS|Designed email|Text email)\s*$/im.exec(
    p.content
  )?.[1]
  const channel: CampaignFormat =
    format === 'SMS'
      ? 'sms'
      : html || format === 'Designed email'
        ? 'email_design'
        : 'email_text'
  const dateText = /^Planned date:\s*(\d{4}-\d{2}-\d{2})\s*$/im.exec(
    p.content
  )?.[1]
  const date = z.iso.date().safeParse(dateText).data ?? null
  return {
    title: p.title,
    channel,
    date,
    subject:
      /^(?:#{1,3}[ \t]*)?Subject:[ \t]*(.+)$/im.exec(p.content)?.[1] ?? null,
    html: html ? originalPreviewHtml(previewFooterTags(html, null)) : null,
    text: html
      ? htmlToText(html)
      : p.content
          .replace(
            /^(?:#{1,3}[ \t]*)?(?:Format|Planned date|Subject|Preheader|Preview(?: text)?):.*$/gim,
            ''
          )
          .replace(/^#{1,3}[ \t]+/gm, '')
          .replace(/^\s*-{3,}[ \t]*$/gm, '')
          .replace(/\*\*([^*]+)\*\*/g, '$1')
          .replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '$1\n$2')
          .trim()
  }
}
