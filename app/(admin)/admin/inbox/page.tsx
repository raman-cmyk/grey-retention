import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BlockLibraryCard } from '@/features/block-library/admin-card'
import { readBlockLibraryCount } from '@/features/block-library/count'
import { competitorAdminData } from '@/features/inbox/admin/competitors'
import {
  BestPicks,
  BrandRequests,
  CollectorCard,
  ObserverBrands,
  RecentEmails,
  SenderRegistry
} from '@/features/inbox/admin/competitor-views'
import { inboxAdminData } from '@/features/inbox/admin/data'
import { observerBrandsData } from '@/features/inbox/admin/observer-brands'
import { createClient } from '@/lib/supabase/server'
import {
  AddBrand,
  BrandDirectory,
  OpsQueue
} from '@/features/inbox/admin/views'

export const metadata: Metadata = { title: 'Inspiration inbox' }
/** Sync now reads the inbox in this page's action (at most 50 seconds). */
export const maxDuration = 60

/**
 * The inbox ops queue and the competitor brand directory (INB-004), the
 * block library's count (DES-ENGINE-004), and the competitor tools
 * (GROS-INS-003): the collector inbox with Sync now, the brands rated
 * Exemplary in the Observer Sheet with their niche, the brands stores
 * asked for, the latest emails to correct, pick or remove, the best picks
 * and every sender.
 */
export default async function InboxAdminPage() {
  await requireRequestContext('admin')
  const [data, competitors, observer, member, blocks] = await Promise.all([
    inboxAdminData(),
    competitorAdminData().catch(() => null),
    observerBrandsData().catch(() => null),
    adminAlsoMember(),
    createClient()
      .then((db) => (db ? readBlockLibraryCount(db) : null))
      .catch(() => null)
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
          {competitors ? (
            <CollectorCard collector={competitors.collector} />
          ) : null}
          <ObserverBrands data={observer ?? { state: 'unavailable' }} />
          <OpsQueue tasks={data.tasks} brands={data.brands} />
          {competitors ? (
            <>
              <BrandRequests requests={competitors.requests} />
              <RecentEmails emails={competitors.emails} />
              <BestPicks picks={competitors.picks} />
              <SenderRegistry
                senders={competitors.senders}
                brands={data.brands}
              />
            </>
          ) : (
            <ErrorState
              title="The competitor tools did not open"
              reason="The emails, picks and senders could not be read. Reload the page to try again."
              action={<ButtonLink href="/admin/inbox" label="Try again" />}
            />
          )}
          <BrandDirectory brands={data.brands} />
          <BlockLibraryCard count={blocks} />
          <AddBrand />
        </>
      )}
    </AdminPage>
  )
}
