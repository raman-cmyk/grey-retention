import type { BlockBrand } from '@/features/email/blocks/brand'
import { renderEmail } from '@/features/email/blocks/render'
import type { Draft } from '@/features/email/assembly/assemble'

/**
 * The checked draft's blocks as coded HTML, as Klaviyo gets it (REL-FTR):
 * the footer has Klaviyo's tags and every picture is an https link.
 * Screens and screenshots show it through `previewFooterTags`.
 */
export function designA(draft: Draft, brand: BlockBrand) {
  return {
    blocks: draft.blocks,
    html: renderEmail({
      blocks: draft.blocks,
      brand,
      subject: draft.subject,
      preheader: draft.preheader,
      mode: 'klaviyo'
    })
  }
}
