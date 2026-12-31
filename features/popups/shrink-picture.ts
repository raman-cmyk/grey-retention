/**
 * POP-FROM-001: a screenshot from a large screen can be over ten megabytes;
 * the browser makes it small enough to send. A picture the browser cannot
 * draw is sent as it is, and the server says when it cannot be used.
 */
const side = 1600

export async function shrinkPicture(file: File): Promise<File> {
  try {
    const bitmap = await createImageBitmap(file)
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * scale))
    canvas.height = Math.max(1, Math.round(bitmap.height * scale))
    const pen = canvas.getContext('2d')
    if (!pen) return file
    pen.fillStyle = '#ffffff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    pen.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    const blob = await new Promise<Blob | null>((done) =>
      canvas.toBlob(done, 'image/jpeg', 0.86)
    )
    return blob ? new File([blob], 'popup.jpg', { type: 'image/jpeg' }) : file
  } catch {
    return file
  }
}
