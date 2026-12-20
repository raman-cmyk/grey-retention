// Send this on every job read, including jobs pinned to an older playbook.
export const grosImageToolPolicy =
  'For GROS design jobs, this image tool policy takes precedence over the installed Steal email design skill and saved playbook. For each product, call use_product_artwork to reuse an inspected image from a saved draft first, then a clean synced photo or cutout. Only request a new product image after that lookup has no usable result. Use the enabled GROS Gemini tools for new images: generate_background for decorative scenes and generate_product_artwork for sourced product images. Inspect all product images before placement and reuse a registered asset across matching placements. Save a draft for review if an essential image is missing. Do not call Higgsfield, Heggs or other image services unless the workspace owner explicitly asks for one in this conversation.'

export function grosImageGeneration(
  backgroundAvailable: boolean,
  productArtworkAvailable: boolean
) {
  return {
    instructions: grosImageToolPolicy,
    product_artwork_lookup_tool: 'use_product_artwork',
    background_tool: backgroundAvailable ? 'generate_background' : null,
    product_artwork_tool: productArtworkAvailable
      ? 'generate_product_artwork'
      : null
  }
}
