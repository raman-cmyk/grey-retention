import 'server-only'
import { readDraft } from './drafts'
import type { KlaviyoClient } from './client'
import { fingerprints } from '@/features/klaviyo/push/fingerprints'
import { designEdited, shownOf } from '@/features/klaviyo/push/shown'
/** Every recorded variation must still exist exactly once, with the same
 * content and safe test allocation. Fingerprint sets alone lose duplicates. */
export async function assertUnchangedDraft(
  client: KlaviyoClient,
  campaign: string,
  message: string,
  proof: { written?: unknown; shown?: unknown; ab?: unknown }
) {
  const remote = await readDraft(client, message)
  const shown = typeof proof.shown === 'string' ? proof.shown : null
  const recorded = shown ? Object.keys(shownOf(shown)).sort() : []
  const actual = remote?.variations.map((v) => v.id).sort() ?? []
  if (
    !remote ||
    remote.campaignId !== campaign ||
    remote.status !== 'draft' ||
    !proof.written ||
    !shown ||
    actual.length < 1 ||
    actual.length > 2 ||
    new Set(actual).size !== actual.length ||
    JSON.stringify(actual) !== JSON.stringify(recorded) ||
    fingerprints(remote.variations) !== proof.written ||
    (actual.length === 2 &&
      (proof.ab !== 'verified' || remote.winnerPercentage !== 0)) ||
    (actual.length === 1 &&
      remote.winnerPercentage != null &&
      remote.winnerPercentage !== 0) ||
    (await designEdited(client, remote, shown)) !== false
  )
    throw new Error(
      'The campaign changed in Klaviyo. Review its content and test settings before scheduling.'
    )
  return remote
}
