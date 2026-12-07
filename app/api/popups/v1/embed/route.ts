import { popupLoader } from '@/features/popups/loader'

/** POP-001: the storefront embed script (public, cacheable, no data). */
export function GET() {
  return new Response(popupLoader, {
    headers: {
      'content-type': 'application/javascript; charset=utf-8',
      'cache-control': 'public, max-age=300',
      'access-control-allow-origin': '*',
      'cross-origin-resource-policy': 'cross-origin',
      'x-content-type-options': 'nosniff'
    }
  })
}
