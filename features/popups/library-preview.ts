import { generateContent, type BrandInputs } from './brand-values'
import { buildPopup } from './build'
import type { CompiledTemplate } from './compile'
import { offerCode, showsSuccessCode } from './content'

/**
 * POP-FIX-103: library cards show what the owner would get, built by the
 * same builder as "Your popups", filled from the current brand. Anything the
 * brand does not have yet comes from a neutral sample store, so every card
 * shows a complete popup (logo or name, heading, picture, offer and its
 * interactive step). Preview only: nothing here is saved or published.
 */

/** A plain sample picture: a flat product shape, no words. */
export const samplePhoto = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="#dfe3dc"/><rect x="190" y="250" width="220" height="330" rx="28" fill="#b9c2b3"/><rect x="235" y="200" width="130" height="70" rx="16" fill="#a3ad9c"/></svg>'
)}`

export const sampleBrand: BrandInputs = {
  brandName: 'Sample Store',
  domain: null,
  logo: null,
  colors: ['#2f5d46', '#1c1c1c', '#ffffff'],
  fonts: [],
  photos: [],
  codes: [
    {
      id: '00000000-0000-4000-8000-000000000000',
      code: 'SAMPLE10',
      percent: 10
    }
  ],
  maxDiscountPercent: 10,
  lists: []
}

/** The brand's own values first; the sample store fills only what is missing. */
export function previewBrand(brand: BrandInputs | null): BrandInputs {
  if (!brand) return sampleBrand
  return {
    ...brand,
    brandName: brand.brandName.trim() || sampleBrand.brandName,
    colors: brand.colors.length ? brand.colors : sampleBrand.colors,
    codes: brand.codes.length ? brand.codes : sampleBrand.codes,
    maxDiscountPercent: brand.codes.length
      ? brand.maxDiscountPercent
      : sampleBrand.maxDiscountPercent,
    // A sample store has its own offer; a store that gives none still sees
    // what a design with one looks like (it never goes live that way).
    newVisitor:
      brand.newVisitor?.state === 'offer'
        ? brand.newVisitor
        : { state: 'unset' },
    // A picture shows the new visitor's version only.
    groups: [],
    lists: []
  }
}

/** The picture alone; `libraryPicture` also says the code it gives. */
export const libraryPreview = (
  ...input: Parameters<typeof libraryPicture>
): string => libraryPicture(...input).document

export function libraryPicture(
  compiled: CompiledTemplate,
  brand: BrandInputs | null,
  options: {
    askFirst?: boolean
    /** Pictures the cards before it show; its own is added (POP-PHOTO-303). */
    used?: Set<string>
  } = {}
): { document: string; code: string | null } {
  const inputs = previewBrand(brand)
  const { content } = generateContent(compiled, inputs, {
    askFirst: options.askFirst,
    usedImages: [...(options.used ?? [])]
  })
  const { image } = content.values
  if (image && options.used) {
    // Every good photo was shown: start the round again.
    if (options.used.has(image)) options.used.clear()
    options.used.add(image)
  }
  const values = content.values.image
    ? content.values
    : { ...content.values, image: samplePhoto }
  return {
    document: buildPopup(
      compiled,
      { ...content, values },
      { brandName: inputs.brandName, mode: 'preview' }
    ).document,
    code: showsSuccessCode(content) ? offerCode(content.offer) : null
  }
}
