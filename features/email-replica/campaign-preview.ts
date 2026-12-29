import { parse, type DefaultTreeAdapterTypes as T } from 'parse5'
import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import { originalPreviewHtml } from '@/features/inbox/original-preview-html'
import type { CampaignEdits, ReferenceCampaign } from './campaign-contract'
import { editedCampaign } from './campaign-content'

export type CampaignLinkContexts = Record<string, string[]>

const words = (value: string) => value.replace(/\s+/g, ' ').trim().slice(0, 100)

/** Only describe destinations already attached to the checked draft. The
 * archived competitor is never used to label this brand's links. */
export function campaignLinkContexts(
  draft: NonNullable<ReferenceCampaign['draft']>
): CampaignLinkContexts {
  const attached = new Set(draft.links)
  const contexts: CampaignLinkContexts = Object.create(null)
  const visit = (node: T.Node) => {
    if (!('childNodes' in node)) return
    if ('tagName' in node && node.tagName === 'a') {
      const href = node.attrs.find((a) => a.name === 'href')?.value
      if (href && attached.has(href)) {
        let text = ''
        const pictures: string[] = []
        const content = (child: T.Node) => {
          if (child.nodeName === '#text') text += (child as T.TextNode).value
          if ('tagName' in child && child.tagName === 'img') {
            const alt = words(
              child.attrs.find((a) => a.name === 'alt')?.value ?? ''
            )
            if (alt) pictures.push(`${alt} image`)
          }
          if ('childNodes' in child) child.childNodes.forEach(content)
        }
        content(node)
        const labels = [words(text), ...pictures].filter(Boolean)
        contexts[href] = [...new Set([...(contexts[href] ?? []), ...labels])]
      }
    }
    node.childNodes.forEach(visit)
  }
  visit(parse(draft.html))
  return contexts
}

/** The HTML is the review artifact. Screenshots are a render fallback, not
 * the campaign itself. All navigation and active content remain removed. */
export function campaignHtmlPreview(
  draft: NonNullable<ReferenceCampaign['draft']>,
  edits: CampaignEdits,
  site: string,
  brandName: string | null,
  ownPages: readonly string[] = []
) {
  const edited = editedCampaign(draft, edits, site, ownPages)
  return originalPreviewHtml(previewFooterTags(edited.html, brandName))
}
