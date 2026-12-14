/** PNG, JPEG or WebP picture check by file signature and extension. */
export function validateDesignBytes(bytes: Uint8Array, name: string) {
  if (bytes.length < 12 || bytes.length > 10 * 1024 * 1024)
    throw new Error('Use a PNG, JPEG or WebP file between 12 bytes and 10 MiB.')
  let mediaType: string
  let extension: string
  if ([137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v)) {
    mediaType = 'image/png'
    extension = 'png'
  } else if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    mediaType = 'image/jpeg'
    extension = 'jpg'
  } else if (
    String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' &&
    String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP'
  ) {
    mediaType = 'image/webp'
    extension = 'webp'
  } else
    throw new Error(
      'File signature must be PNG, JPEG or WebP. SVG, HTML and archives are unavailable for design submission.'
    )
  const allowed =
    mediaType === 'image/jpeg'
      ? /\.jpe?g$/i
      : mediaType === 'image/png'
        ? /\.png$/i
        : /\.webp$/i
  if (!allowed.test(name))
    throw new Error('File extension does not match its image signature.')
  return { mediaType, extension }
}
