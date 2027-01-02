import 'server-only'
import { cache } from 'react'
import { createServiceClient } from '@/lib/supabase/service'
import { messageKey } from './addresses'
import { manualBrandForSender } from './manual-subscriptions'
import { discoverySubscriptions } from './discovery-subscriptions'
import {
  observerEnabled,
  observerSelection,
  type ObserverSelection
} from './observer-sheet'

type Row = {
  id?: string
  inbox_message_id?: string | null
  external_id?: string
  synthetic?: boolean
}
/**
 * GROS-INS-002: one read of the human selection per server render, shared
 * by the library and Your niche (half the Sheets reads on a page). Outside a
 * render (actions, the worker) every call reads afresh; nothing is ever
 * kept across requests.
 */
const currentSelection = cache(() => observerSelection().read())
const currentCatalog = cache(() => observerSelection().readCatalog())

/** Recheck on display AND reference use. Derived GROS records never own ratings.
 * Caller has already read rows through workspace membership/follow/hide rules.
 * The service lookup returns only the provenance of those authorized IDs.
 */
export async function observerAllowed<T extends Row>(
  rows: T[],
  source?: ObserverSelection
): Promise<T[]> {
  if (!rows.length) return rows
  if (!source && !observerEnabled()) return rows
  const catalog = source?.readCatalog
    ? await source.readCatalog()
    : !source
      ? await currentCatalog()
      : undefined
  const selected =
    catalog?.emails ?? (await (source ? source.read() : currentSelection()))
  const ids = new Set(selected.map((r) => 'observer:' + r.id))
  const keys = new Set(
    selected
      .filter((r) => r.messageId)
      .map((r) => 'msg:' + messageKey(r.messageId, new Uint8Array()))
  )
  const unresolved = rows.filter(
    (r) => !r.synthetic && !keys.has(r.external_id ?? '') && r.inbox_message_id
  )
  const permitted = new Set<string>()
  if (unresolved.length) {
    const service = createServiceClient()
    if (!service) throw Error('Observer provenance unavailable')
    const list = [...new Set(unresolved.map((r) => r.inbox_message_id!))]
    for (let i = 0; i < list.length; i += 100) {
      const result = await service
        .from('inbox_messages')
        .select('id,transport_id,capture_id,from_address')
        .in('id', list.slice(i, i + 100))
      if (result.error) throw Error('Observer provenance unavailable')
      const manualRows = (result.data ?? []).filter((r) =>
        /^observer:(manual|history|extra)-[a-f0-9]{1,16}$/.test(
          r.transport_id ?? ''
        )
      )
      const domains = new Map<string, string>()
      if (manualRows.length && catalog?.brands?.length) {
        const captures = await service
          .from('competitor_captures')
          .select('id,domain')
          .in('id', [
            ...new Set(
              manualRows
                .map((r) => r.capture_id)
                .filter((id): id is string => !!id)
            )
          ])
        if (captures.error) throw Error('Manual provenance unavailable')
        for (const capture of captures.data ?? [])
          domains.set(capture.id, capture.domain)
      }
      for (const row of result.data ?? []) {
        if (
          ids.has(row.transport_id ?? '') ||
          (/^observer:(manual|history|extra)-[a-f0-9]{1,16}$/.test(
            row.transport_id ?? ''
          ) &&
            !!row.capture_id &&
            manualBrandForSender(
              discoverySubscriptions(catalog),
              row.from_address ?? ''
            )?.domain === domains.get(row.capture_id) &&
            domains.has(row.capture_id))
        )
          permitted.add(row.id)
      }
    }
  }
  return rows.filter(
    (r) =>
      r.synthetic ||
      keys.has(r.external_id ?? '') ||
      permitted.has(r.inbox_message_id ?? '')
  )
}
