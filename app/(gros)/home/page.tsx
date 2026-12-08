import type { Metadata } from 'next'
import { Suspense } from 'react'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { validMessageCursor } from '@/features/gros/params'
import { askReadModel } from '@/features/gros/read-model'
import { AskContent } from '@/features/gros/screen'
import { homeDashboardRead } from '@/features/home/dashboard-read'
import { HomePromptProvider } from '@/features/home/prompt-context'
import { HomeOverview } from '@/features/home/screen'
export const metadata: Metadata = { title: 'Home' }
export const maxDuration = 120
type Params = { chat?: string | string[]; before?: string | string[] }
/** Independent streams keep analytics from holding up the conversation. */
export default function HomePage({
  searchParams
}: {
  searchParams: Promise<Params>
}) {
  return (
    <HomePromptProvider>
      <AppPage current="home" title="Home">
        <Suspense
          fallback={
            <div
              className="min-h-[430px] rounded-[20px] bg-white p-8"
              aria-busy="true"
            >
              <p role="status">Opening Ask GROS</p>
            </div>
          }
        >
          <HomeChat searchParams={searchParams} />
        </Suspense>
        <Suspense
          fallback={
            <p role="status" className="py-6 text-sm text-[var(--stone)]">
              Opening your campaign setup and results
            </p>
          }
        >
          <Overview />
        </Suspense>
      </AppPage>
    </HomePromptProvider>
  )
}
async function HomeChat({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const view = await askReadModel(context, {
    chat: params.chat,
    before: validMessageCursor(params.before)
  })
  return <AskContent view={view} home />
}
async function Overview() {
  const context = await requireRequestContext('client')
  const view = await homeDashboardRead(context)
  return <HomeOverview view={view} />
}
