import sharp from 'sharp'
import { AiProviderError, type AiImage } from './contracts'
/** Server opt-in only. Actual decoded pixels bound the reservation, not caller-provided dimensions. */
export async function openAiVisionAllowance(images: AiImage[]) {
  let pixels = 0,
    tokens = 0
  for (const image of images) {
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(image.mediaType))
      throw new AiProviderError('rejected_request', 'none', {
        diagnostic: 'vision_format_unsupported'
      })
    let meta
    try {
      meta = await sharp(Buffer.from(image.base64, 'base64'), {
        limitInputPixels: 12000000
      }).metadata()
    } catch {
      throw new AiProviderError('rejected_request', 'none', {
        diagnostic: 'vision_image_invalid'
      })
    }
    if (
      !meta.width ||
      !meta.height ||
      (meta.pages ?? 1) !== 1 ||
      !['png', 'jpeg', 'webp'].includes(meta.format ?? '') ||
      meta.width > 6000 ||
      meta.height > 6000 ||
      image.mediaType !==
        'image/' + (meta.format === 'jpeg' ? 'jpeg' : meta.format)
    )
      throw new AiProviderError('rejected_request', 'none', {
        diagnostic: 'vision_image_invalid'
      })
    pixels += meta.width * meta.height
    if (pixels > 12000000)
      throw new AiProviderError('rejected_request', 'none', {
        diagnostic: 'vision_pixel_limit'
      })
    // Deliberately above published patch multipliers (up to 2.46×). No reliance on high-detail downscaling.
    tokens +=
      Math.ceil(meta.width / 32) * Math.ceil(meta.height / 32) * 16 + 1024
  }
  return tokens
}
