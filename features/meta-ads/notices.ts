/** META-ADS-001: where the Meta sign-in comes back, and what it says. */
export const metaStateCookie = 'gros-meta-ads-state'
export const metaCookiePath = '/api/v1/meta-ads'

export const metaNotices: Record<string, string> = {
  'meta-connected':
    'Your Meta ad account is connected. GROS reads its ads now and then every week.',
  'meta-choose': 'Meta is connected. Choose the ad account GROS should read.',
  'meta-no-accounts':
    'This Facebook login has no ad account GROS can read. Sign in with a person who has access to the brand’s ad account.',
  'meta-cancelled': 'Connecting Meta was cancelled. Nothing changed.',
  'meta-failed': 'Meta could not connect. Try again in a minute.',
  'meta-not-set-up':
    'Meta is not set up for GROS yet. The platform owner adds the Meta app first.'
}

/** Settings' Connections section with a notice. */
export function metaReturnUrl(base: string, notice: string): URL {
  const url = new URL('/settings', base)
  url.searchParams.set('connection', notice)
  url.hash = 'meta-ads'
  return url
}
