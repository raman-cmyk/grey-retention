/** Accept actual MCP/SDK image blocks, never arbitrary export URLs or model text. */
export function inlineAssets(provider) {
  if (provider?.isError) throw new Error('figma_tool_failed')
  const images = []
  for (const block of provider?.content ?? []) {
    if (block.type !== 'image') continue
    const source = block.source ?? {
      type: 'base64',
      media_type: block.mimeType,
      data: block.data
    }
    if (
      source.type !== 'base64' ||
      !['image/png', 'image/jpeg'].includes(source.media_type) ||
      typeof source.data !== 'string' ||
      source.data.length > 6_000_000
    )
      throw new Error('invalid_inline_image')
    const data = Buffer.from(source.data, 'base64')
    const png =
      data.length >= 24 &&
      data.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
    const jpeg =
      data.length >= 4 && data[0] === 255 && data[1] === 216 && data[2] === 255
    if (!(source.media_type === 'image/png' ? png : jpeg))
      throw new Error('image_signature_mismatch')
    images.push({
      bytes: data,
      mediaType: source.media_type,
      extension: png ? 'png' : 'jpg'
    })
  }
  if (!images.length) throw new Error('inline_previews_missing')
  return images
}
