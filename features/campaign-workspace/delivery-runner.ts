import 'server-only'
import { runBuildDelivery } from './delivery-worker'
import { deliveryDb, type DeliveryDb } from './delivery-store'
/** Accelerate one persisted intent after the response, even if its tab closes.
 * The database remains the queue; a stopped request leaves a reclaimable lease. */
export async function continueBuildDelivery(
  db: DeliveryDb,
  id: string,
  deps: {
    run?: typeof runBuildDelivery
    wait?: (ms: number) => Promise<void>
    now?: () => number
  } = {}
) {
  const now = deps.now ?? Date.now,
    deadline = now() + 120000,
    run = deps.run ?? runBuildDelivery
  const wait =
    deps.wait ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)))
  for (let n = 0; n < 12 && now() + 20000 < deadline; n++) {
    if ((await run(db, id)) === false) return // Another request holds the lease, or this job is not due.
    const row = await deliveryDb(db)
      .from('build_delivery_jobs')
      .select('state,available_at')
      .eq('id', id)
      .maybeSingle()
    if (
      row.error ||
      !row.data ||
      !['queued', 'checking'].includes(row.data.state)
    )
      return
    await wait(
      Math.min(5000, Math.max(500, Date.parse(row.data.available_at) - now()))
    )
  }
}
