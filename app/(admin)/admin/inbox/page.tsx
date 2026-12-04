import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BlockLibraryCard } from '@/features/block-library/admin-card'
import { readBlockLibraryCount } from '@/features/block-library/count'
import { inboxAdminData } from '@/features/inbox/admin/data'
import {
  observerStatus,
  scannerTaskKinds
} from '@/features/inbox/admin/observer-status'
import {
  ObserverSourceCard,
  SheetBrandDirectory,
  sheetDirectory
} from '@/features/inbox/admin/observer-views'
import {
  observerEnabled,
  observerSelection
} from '@/features/inbox/observer-sheet'
import { createClient } from '@/lib/supabase/server'
import {
  AddBrand,
  BrandDirectory,
  OpsQueue
} from '@/features/inbox/admin/views'

export const metadata: Metadata = { title: 'Inspiration inbox' }

/**
 * The inbox ops queue and the competitor brand directory (INB-004), and
 * the block library's count (DES-ENGINE-004). With the Observer Sheet as
 * the source (GROS-OBS-002) the page shows the Sheet's approved emails and
 * brands instead: no tasks from the old whole-inbox scanner, no brand
 * added by hand.
 */
export default async function InboxAdminPage() {
  await requireRequestContext('admin')
  const sheet = observerEnabled()
  const [data, member, blocks, status] = await Promise.all([
    inboxAdminData(),
    adminAlsoMember(),
    createClient()
      .then((db) => (db ? readBlockLibraryCount(db) : null))
      .catch(() => null),
    sheet
      ? createClient()
          .then((db) => (db ? observerStatus(db, observerSelection()) : null))
          .catch(() => null)
      : null
  ])
  return (
    <AdminPage current="inbox" title="Inspiration inbox" member={member}>
      {!data ? (
        <ErrorState
          title="The inbox did not open"
          reason="The inbox could not be read. Reload the page to try again."
          action={<ButtonLink href="/admin/inbox" label="Try again" />}
        />
      ) : (
        <>
          {sheet ? (
            status ? (
              <ObserverSourceCard status={status} />
            ) : (
              <ErrorState
                title="The Observer status did not open"
                reason="The Sheet's approved emails could not be counted. Reload the page to try again."
                action={<ButtonLink href="/admin/inbox" label="Try again" />}
              />
            )
          ) : null}
          <OpsQueue
            tasks={
              sheet
                ? data.tasks.filter((t) => !scannerTaskKinds.includes(t.kind))
                : data.tasks
            }
            brands={data.brands}
          />
          {sheet ? (
            status ? (
              <SheetBrandDirectory rows={sheetDirectory(status, data.brands)} />
            ) : null
          ) : (
            <BrandDirectory brands={data.brands} />
          )}
          <BlockLibraryCard count={blocks} />
          {sheet ? null : <AddBrand />}
        </>
      )}
    </AdminPage>
  )
}
