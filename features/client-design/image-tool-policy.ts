// Send this on every job read, including jobs pinned to an older playbook.
export const grosImageToolPolicy = [
  'For GROS design jobs, this image tool policy takes precedence over any installed skill and the saved playbook.',
  'For each product, call use_product_artwork to reuse an inspected image from the newest eligible saved draft first, then a clean synced photo or cutout.',
  'Inspect the selected image against the current packaging and approved claims. If it fails, retry use_product_artwork with all rejected registered asset IDs in rejected_asset_ids. Check the next existing option before requesting new artwork. Carry the same rejected_asset_ids into generate_product_artwork when the lookup runs out of usable choices. Refresh the GROS tool list if rejection is missing from the schema.',
  'If use_product_artwork is missing but generate_product_artwork is listed, call the existing tool with the exact synced source. GROS runs the same reuse and catalog checks before it can generate. If both tools are missing, refresh the GROS tool list.',
  'That reuse is for product images only. A background, scene or lifestyle picture rests for ten emails, campaigns and flows together: recent_scenes in get_job says what the last emails showed, and list_brand_photos marks a resting photo with used_emails_ago and lists the rested ones first. Choose a rested photo that fits, or make a scene with another place, subject and light. Never bring an earlier scene back as an upload or a near copy. Use a resting picture only when the owner asked for it or the store has nothing else, and then the one used longest ago.',
  'When no usable image exists and a new image is needed, use the enabled GROS Gemini tools. Use generate_product_artwork for sourced products and generate_background for required decorative scenes.',
  'Use Higgsfield (Heggs) only as a last resort for an essential image. First exhaust usable saved and catalog artwork and verify that GROS Gemini is unavailable or failed to produce a usable image. The workspace owner must have authorized Higgsfield for the job or workflow. The installed skill and tool list describe capabilities. A product image still needs an exact synced source.',
  'Inspect product images before placement and reuse registered artwork across matching placements. Continue with available assets and live type when possible. Save a draft for review if an essential image is missing.'
].join(' ')

/** The same for a flow email, where facts need no approval (FLOW-OFFER-001). */
export const flowImageToolPolicy = grosImageToolPolicy.replace(
  'Inspect the selected image against the current packaging and approved claims. If it fails,',
  'Inspect the selected image against the current packaging. Words printed on the product are never a reason to reject it. If it shows another product or package,'
)

export function grosImageGeneration(
  backgroundAvailable: boolean,
  productArtworkAvailable: boolean,
  policy = grosImageToolPolicy
) {
  return {
    instructions: policy,
    product_artwork_lookup_tool: 'use_product_artwork',
    background_tool: backgroundAvailable ? 'generate_background' : null,
    product_artwork_tool: productArtworkAvailable
      ? 'generate_product_artwork'
      : null
  }
}
