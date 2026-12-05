import type { Metadata } from 'next'
import { observerEnabled } from '@/features/competitors/inbox/observer-sheet'
import { curatedAdminData } from '@/features/competitors/inbox/admin/curated-data'
import { curatedSelection } from '@/features/competitors/inbox/admin/curated-model'
import { CuratedInboxScreen } from '@/features/competitors/inbox/admin/curated-screen'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { ErrorState } from '@/components/gros/states'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BlockLibraryCard } from '@/features/email/block-library/admin-card'
import { readBlockLibraryCount } from '@/features/email/block-library/count'
import { competitorAdminData } from '@/features/competitors/inbox/admin/competitors'
import {
  BestPicks,
  BrandRequests,
  CollectorCard,
  RecentEmails,
  SenderRegistry
} from '@/features/competitors/inbox/admin/competitor-views'
import { inboxAdminData } from '@/features/competitors/inbox/admin/data'
import { createClient } from '@/lib/supabase/server'
import {
  AddBrand,
  BrandDirectory,
  OpsQueue
} from '@/features/competitors/inbox/admin/views'

export const metadata: Metadata = { title: 'Competitor inbox' }
/** Sync now reads the inbox in this page's action (at most 18 seconds). */
export const maxDuration = 60

/**
 * The inbox ops queue and the competitor brand directory (INB-004), the
 * block library's count (DES-ENGINE-004), and the competitor tools
 * (GROS-INS-003): the collector inbox with Sync now, the brands stores
 * asked for, the latest emails to correct, pick or remove, the best picks
 * and every sender.
 */
export default async function InboxAdminPage({
  searchParams
}: {
  searchParams?: Promise<Record<string, string | string[] | undefined>>
}) {
  await requireRequestContext('admin')
  const params = (await searchParams) ?? {}
  if (observerEnabled() && params.view !== 'diagnostics') {
    const [data, member] = await Promise.all([
      curatedAdminData(curatedSelection(params)).catch(() => null),
      adminAlsoMember()
    ])
    return (
      <AdminPage current="inbox" title="Competitor inbox" member={member}>
        {data ? (
          <CuratedInboxScreen
            data={data}
            selection={curatedSelection(params)}
          />
        ) : (
          <ErrorState
            title="The competitor inbox did not open"
            reason="The Sheet or inbox could not be read. Try again; only Exemplary brands are shown here."
            action={<ButtonLink href="/admin/inbox" label="Try again" />}
          />
        )}
      </AdminPage>
    )
  }
  const [data, competitors, member, blocks] = await Promise.all([
    inboxAdminData(),
    competitorAdminData().catch(() => null),
    adminAlsoMember(),
    createClient()
      .then((db) => (db ? readBlockLibraryCount(db) : null))
      .catch(() => null)
  ])
  return (
    <AdminPage current="inbox" title="Inspiration inbox" member={member}>
      {params.view === 'diagnostics' ? (
        <ButtonLink href="/admin/inbox" label="Back to brands" kind="quiet" />
      ) : null}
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
