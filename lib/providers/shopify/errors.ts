/**
 * Why Shopify could not be read:
 * - `rejected`: the client ID, the secret or the sign-in is not accepted.
 * - `not_installed`: the app exists but is not installed on this store.
 * - `other_organization`: the app and the store have different owners.
 * - `unknown_store`: no store answers at this address.
 * - `missing_access`: the app may not read this part of the store.
 * - `rate_limited`, `unavailable`: try again later.
 * - `invalid_response`: Shopify answered in a way this code does not know.
 */
export type ShopifyErrorKind =
  | 'rejected'
  | 'not_installed'
  | 'other_organization'
  | 'unknown_store'
  | 'missing_access'
  | 'rate_limited'
  | 'unavailable'
  | 'invalid_response'

/** Never carries a key, a token or what the store said (only safe codes). */
export class ShopifyError extends Error {
  constructor(
    readonly kind: ShopifyErrorKind,
    readonly details: { status?: number; code?: string; waitMs?: number } = {}
  ) {
    super(`Shopify: ${kind}`)
    this.name = 'ShopifyError'
  }
}

/** Failures only the owner can fix, by connecting again. */
export const ownerFixes: ShopifyErrorKind[] = [
  'rejected',
  'missing_access',
  'not_installed',
  'other_organization',
  'unknown_store'
]
