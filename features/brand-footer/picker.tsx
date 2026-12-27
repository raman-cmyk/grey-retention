import { previewFooterTags } from '@/features/blocks/klaviyo-tags'
import type { FooterBrandView } from './data'
import { FooterForm } from './footer-form'
import { brandFooterHtml, footerStyles, needsSocials } from './render'

/** Stands in for the owner's links until he adds one. */
const sampleSocials = [
  { platform: 'instagram', url: 'https://www.instagram.com/' },
  { platform: 'tiktok', url: 'https://www.tiktok.com/' }
]

/** The footers to choose from, each drawn with the store's own look. */
export function FooterPicker({
  view,
  owner,
  from
}: {
  view: FooterBrandView
  owner: boolean
  from: 'setup' | 'brand'
}) {
  const choices = footerStyles.map(({ key, name }) => {
    const socials =
      view.socials.length || !needsSocials(key) ? view.socials : sampleSocials
    const footer = brandFooterHtml(
      view.brand,
      { style: key, socials },
      'klaviyo'
    )
    return {
      key,
      name,
      html: `<!doctype html><html lang="en"><body style="margin:0;background-color:#ffffff">${previewFooterTags(footer, view.brand.name)}</body></html>`
    }
  })
  return (
    <FooterForm
      choices={choices}
      chosen={view.style ?? 'simple'}
      owner={owner}
      from={from}
    />
  )
}
