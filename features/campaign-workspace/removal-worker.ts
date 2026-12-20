import 'server-only'
import { draftCreationEnabled } from '@/features/gros/work-worker'
import { liveSource } from '@/features/klaviyo-push/live'
import { readDraft } from '@/lib/providers/klaviyo/drafts'
import { removalDb, type RemovalDb, type RemovalRow } from './removal-store'

/** An external campaign can be pulled back once. An uncertain write is followed only by reads. */
export async function checkProviderRemoval(
  db: RemovalDb,
  row: RemovalRow,
  deps: {
    connect?: ReturnType<typeof liveSource>['client']
    read?: typeof readDraft
    enabled?: () => boolean
  } = {}
) {
  const target = () => removalDb(db).from('campaign_list_removals')
  const update = async (
    state: RemovalRow['state'],
    error: string | null = null
  ) => {
    await target()
      .update({ state, error })
      .eq('tenant_id', row.tenant_id)
      .eq('card_id', row.card_id)
      .eq('state', 'pending')
  }
  if (
    row.kind !== 'provider' ||
    row.state !== 'pending' ||
    !row.message_id ||
    !row.provider_campaign_id
  )
    return
  try {
    const client = await (deps.connect ?? liveSource(db).client)(row.tenant_id)
    if (!client)
      return update('blocked', 'Reconnect Klaviyo to confirm the pullback.')
    const remote = await (deps.read ?? readDraft)(client, row.message_id)
    if (!remote || remote.campaignId !== row.provider_campaign_id)
      return update(
        'blocked',
        'Klaviyo could not confirm the campaign identity.'
      )
    if (remote.status === 'draft' || remote.status === 'cancelled')
      return update('removed')
    if (remote.status !== 'scheduled')
      return update(
        'blocked',
        'This campaign has started sending or was already sent.'
      )
    if (row.started) return
    if (!(deps.enabled ?? draftCreationEnabled)() || !client.revertCampaign)
      return update(
        'blocked',
        'Klaviyo campaign changes are disabled. Pull it back in Klaviyo before deleting.'
      )
    const claimed = await target()
      .update({ started: true })
      .eq('tenant_id', row.tenant_id)
      .eq('card_id', row.card_id)
      .eq('state', 'pending')
      .eq('started', false)
      .select('card_id')
      .maybeSingle()
    if (claimed.data) await client.revertCampaign(row.provider_campaign_id)
  } catch {
    // A timeout can follow a successful provider write. A later check will read its outcome.
  }
}
