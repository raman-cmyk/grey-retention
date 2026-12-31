import { ArrowLeft } from 'lucide-react'
import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { ButtonLink } from '@/components/gros/button'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { offerWords } from '@/features/ab-tests/change'
import { testChoices } from '@/features/ab-tests/choices'
import { NewTest } from '@/features/ab-tests/new-test'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'New test' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'

/** ABT-001: the owner makes a test for a flow that is not in Klaviyo yet. */
export default async function NewTestPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const [{ flow }, db] = await Promise.all([searchParams, createClient()])
  if (!db) notFound()
  const { open, closed } = await testChoices(db, context.tenantId)
  return (
    <PageFrame bar={<TopBar current="tests" title="New test" />}>
      <div className="flex items-center gap-[var(--space-4)]">
        <Link
          href="/tests"
          aria-label="Back to A/B tests"
          className="inline-flex size-[var(--control-sm)] shrink-0 items-center justify-center rounded-[var(--radius-pill)] bg-[var(--white)]"
        >
          <ArrowLeft aria-hidden size={20} strokeWidth={2} />
        </Link>
        <h1 className="type-title flex-1">New test</h1>
        <ButtonLink
          href="/popups"
          label="Test a popup"
          kind="outline"
          size="row"
        />
      </div>
      {context.tenantRole === 'owner' ? (
        <NewTest
          asked={typeof flow === 'string' ? flow : undefined}
          closed={closed}
          flows={open.map(({ flow, offers, noOffer, first }) => ({
            id: flow.id,
            name: flow.name,
            offers: offers.map(({ to }) => ({
              code: to.code,
              label: offerWords(to)
            })),
            offerNow: offers[0] ? offerWords(offers[0].from) : null,
            noOffer,
            first
          }))}
        />
      ) : (
        <p className="type-body">Only the workspace owner can make a test.</p>
      )}
    </PageFrame>
  )
}
