/** SHOPIFY-ACCESS: where the Shopify sign-in comes back, and what it says. */
export const shopifyStateCookie = 'gros-shopify-state'
export const shopifyCookiePath = '/api/v1/shopify'

export const shopifyNotices: Record<string, string> = {
  'shopify-connected':
    'Your Shopify store is connected. Signed in this way, GROS only reads it.',
  'shopify-other-store':
    'Shopify is connected, but this store’s website is not your brand’s website. If it is the wrong store, disconnect it now: within the hour GROS checks your discount codes there.',
  'shopify-cancelled': 'Connecting Shopify was cancelled. Nothing changed.',
  'shopify-wait':
    'You tried several times in a short time. Wait 15 minutes, then try again.',
  'shopify-failed':
    'Shopify could not connect. Try again in a minute, or connect with your store’s own key.',
  'shopify-not-set-up':
    'Signing in with Shopify is not available yet. Connect with your store’s own key.'
}

/** Settings' Connections section with a notice. */
export function shopifyReturnUrl(base: string, notice: string): URL {
  const url = new URL('/settings', base)
  url.searchParams.set('connection', notice)
  url.hash = 'shopify'
  return url
}
