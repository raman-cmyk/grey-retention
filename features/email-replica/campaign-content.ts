import { parse, serialize, type DefaultTreeAdapterTypes as T } from 'parse5'
import { emailLinks } from '@/features/release-qa/checks'
import type { WorkProposal } from '@/features/gros/work-contract'
import type { CampaignEdits, ReferenceCampaign } from './campaign-contract'
import { replaceCampaignPictures } from './campaign-pictures'
import { addCampaignSections, replaceCampaignCopy } from './campaign-sections'

export function campaignDraft(proposal: WorkProposal) {
  const html = /```html\s*\n([\s\S]*?)```/i.exec(proposal.content)?.[1]
  const subject = /^Subject:[ \t]*(.+)$/im.exec(proposal.content)?.[1]
  const preview = /^Preheader:[ \t]*(.*)$/im.exec(proposal.content)?.[1] ?? ''
  if (!html || !subject)
    throw new Error('The agent did not return a complete email design.')
  return { html, subject, preview, links: emailLinks(html) }
}
/** File name for the downloaded email, from its subject line. */
export function campaignDownloadName(subject: string) {
  const slug = subject
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 60)
    .replace(/-+$/, '')
  return `${slug || 'email'}.html`
}
/** Claude designs save their links the way a browser writes them. */
const normalized = (href: string) => {
  try {
    return new URL(href).href
  } catch {
    return href
  }
}
export function editedCampaign(
  draft: NonNullable<ReferenceCampaign['draft']>,
  edits: CampaignEdits,
  site: string,
  /** GROS-ASK-005: pages the owner named himself, also on another site. */
  ownPages: readonly string[] = []
) {
  const own = new URL(site)
  const destinations = new Map<string, string>()
  for (const link of edits.links) {
    const url = new URL(link.to)
    if (
      !draft.links.includes(link.from) ||
      destinations.has(link.from) ||
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      (url.port && url.port !== '443') ||
      (url.hostname.replace(/^www\./, '') !==
        own.hostname.replace(/^www\./, '') &&
        !ownPages.includes(url.href))
    )
      throw new Error(
        'Each link must use your brand website and match an existing design link.'
      )
    destinations.set(link.from, link.to)
  }
  if (destinations.size !== draft.links.length)
    throw new Error('Review every link attached to this design.')
  const doc = parse(draft.html)
  const walk = (parent: T.ParentNode) => {
    for (const node of parent.childNodes) {
      if (!('tagName' in node)) continue
      for (const attr of node.attrs)
        if (node.tagName === 'a' && attr.name === 'href') {
          const same = normalized(attr.value)
          const to = destinations.get(attr.value) ?? destinations.get(same)
          // An untouched link keeps the exact spelling that was approved.
          if (to && to !== same) attr.value = to
        }
      if (
        node.tagName === 'title' ||
        node.attrs.some((a) => a.name === 'data-replica-preview')
      )
        node.childNodes = [
          {
            nodeName: '#text',
            value: node.tagName === 'title' ? edits.subject : edits.preview,
            parentNode: node
          }
        ]
      walk(node)
    }
  }
  walk(doc)
  if (edits.copy?.length) replaceCampaignCopy(doc, edits.copy)
  if (edits.images?.length) replaceCampaignPictures(doc, edits.images)
  const sectionLinks = edits.sections?.length
    ? addCampaignSections(doc, edits.sections, own)
    : []
  return {
    ...draft,
    subject: edits.subject,
    preview: edits.preview,
    html: serialize(doc),
    links: [...new Set([...destinations.values(), ...sectionLinks])]
  }
}
