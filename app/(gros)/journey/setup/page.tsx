import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  Problem,
  SampleNote,
  setupHref,
  Tabs,
  Updating
} from '@/features/journey/parts'
import { journeyView } from '@/features/journey/read'
import { SetupScreen } from '@/features/journey/setup-screen'

export const metadata: Metadata = { title: 'Flow setup' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
export const maxDuration = 60

/** FLOW-101: which of the store's events reach Klaviyo. */
export default async function JourneySetupPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const { signal } = await searchParams
  const view = await journeyView(context)
  return (
    <AppPage current="flows" title="Flow setup">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Tabs current="setup" />
        <SampleNote sample={view.state === 'ready' && view.sample} />
        <Updating view={view} />
      </div>
      {view.state === 'ready' ? (
        <SetupScreen journey={view.journey} now={new Date()} asked={signal} />
      ) : (
        <Problem problem={view} here={setupHref} />
      )}
    </AppPage>
  )
}
