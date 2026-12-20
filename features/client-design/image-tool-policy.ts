// Send this on every job read, including jobs pinned to an older playbook.
export const grosImageToolPolicy =
  'For GROS design jobs, this image tool policy takes precedence over the installed Steal email design skill and saved playbook. Use only the enabled GROS Gemini tools for new images: generate_background for decorative scenes and generate_product_artwork for sourced product images. If a tool is unavailable or the image fails inspection, use verified catalog photos, cutouts or approved GROS assets. Save a draft for review if an essential image is missing. Do not call Higgsfield, Heggs or other image services unless the workspace owner explicitly asks for one in this conversation.'

export function grosImageGeneration(
  backgroundAvailable: boolean,
  productArtworkAvailable: boolean
) {
  return {
    instructions: grosImageToolPolicy,
    background_tool: backgroundAvailable ? 'generate_background' : null,
    product_artwork_tool: productArtworkAvailable
      ? 'generate_product_artwork'
      : null
  }
}
