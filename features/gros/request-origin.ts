/** Check the browser-facing authority; Next normalizes loopback URL hosts. */
export function sameGrosOrigin(request: {
  headers: Headers
  nextUrl: { protocol: string }
}) {
  const host = request.headers.get('host')
  return (
    !!host &&
    ['http:', 'https:'].includes(request.nextUrl.protocol) &&
    request.headers.get('origin') === `${request.nextUrl.protocol}//${host}`
  )
}
