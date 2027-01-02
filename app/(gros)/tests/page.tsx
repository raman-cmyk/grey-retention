import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { keptIdeas, testChoices } from '@/features/ab-tests/choices'
import { openIdeas } from '@/features/ab-tests/ideas'
import { popupPlaces } from '@/features/ab-tests/places-read'
import { readAbTests } from '@/features/ab-tests/read'
import { BestToTest, TestsScreen } from '@/features/ab-tests/screen'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'A/B tests' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
/** Finding the best test reads Klaviyo, then asks the AI. */
export const maxDuration = 120

/** ABT-001: every A/B test of the store, and the best thing to test next. */
export default async function TestsPage() {
  const context = await requireRequestContext('client')
  const db = await createClient()
  if (!db) notFound()
  const [all, choices, ideas] = await Promise.all([
    readAbTests(context, db),
    testChoices(db, context.tenantId).catch(() => null),
    keptIdeas(db, context.tenantId)
  ])
  const kept = ideas?.ideas ?? []
  const popups = kept.some((i) => i.source === 'popup')
    ? await popupPlaces(context, db).catch(() => [])
    : []
  return (
    <PageFrame bar={<TopBar current="tests" title="A/B tests" />}>
      <TestsScreen
        {...all}
        best={
          <BestToTest
            ideas={openIdeas(kept, {
              choices: choices?.open ?? [],
              codes: choices?.codes ?? null,
              popups
            })}
            at={
              ideas
                ? new Date(ideas.at).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric'
                  })
                : null
            }
            canFind={context.tenantRole === 'owner'}
          />
        }
      />
    </PageFrame>
  )
}
