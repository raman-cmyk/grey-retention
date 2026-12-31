import type { Metadata } from 'next'
import { Suspense, type ReactNode } from 'react'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readCustomerInsightsSoon } from '@/features/audiences/insights-live'
import { keepFlowsReady } from '@/features/journey/read'
import { audiencesReadModel } from '@/features/audiences/read-model'
import { KlaviyoSavings } from '@/features/home/klaviyo-savings'
import { createServiceClient } from '@/lib/supabase/service'
import { validMessageCursor } from '@/features/gros/params'
import { askReadModel } from '@/features/gros/read-model'
import { readAutopilot } from '@/features/autopilot/service'
import { AskContent } from '@/features/gros/screen'
import { homeDashboardRead } from '@/features/home/dashboard-read'
import { HomePromptProvider } from '@/features/home/prompt-context'
import { HomeOverview } from '@/features/home/screen'
import { Stopped } from '@/features/home/stopped'
import { readStopped } from '@/features/home/stopped-read'
import { mayFix } from '@/features/needs/registry'
import { needsPage } from '@/features/needs/page-read'
import { NeedsHomeCard } from '@/features/needs/screen'
import { createClient } from '@/lib/supabase/server'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'
import '@/app/styles/campaign-modals.css'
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
        <Suspense fallback={null}>
          <WhatStopped />
        </Suspense>
        <Suspense fallback={null}>
          <NeedsBlock />
        </Suspense>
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
          <Overview
            savings={
              <Suspense fallback={null}>
                <Savings />
              </Suspense>
            }
          />
        </Suspense>
      </AppPage>
    </HomePromptProvider>
  )
}
/** ONB-203: first on Home, only while something that worked has stopped. */
async function WhatStopped() {
  const context = await requireRequestContext('client')
  const db = await createClient()
  const view = db
    ? await readStopped(db, createServiceClient(), context.tenantId)
    : null
  return view ? (
    <Stopped view={view} canFix={mayFix(view, context.tenantRole ?? 'staff')} />
  ) : null
}
/** UI-BRAND-7, the owner: "what GROS needs to be in home too". */
async function NeedsBlock() {
  const context = await requireRequestContext('client')
  const role = context.tenantRole
  return (
    <NeedsHomeCard
      needs={await needsPage(context.tenantId).catch(() => null)}
      role={role === 'owner' || role === 'admin' ? role : 'staff'}
    />
  )
}

async function HomeChat({ searchParams }: { searchParams: Promise<Params> }) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const db = await createClient()
  const [view, autopilot] = await Promise.all([
    askReadModel(context, {
      chat: params.chat,
      before: validMessageCursor(params.before)
    }),
    // The chat opens as before when this cannot be read.
    db ? readAutopilot(db, context).catch(() => null) : null
  ])
  return <AskContent view={view} home autopilot={autopilot} />
}
async function Overview({ savings }: { savings: ReactNode }) {
  const context = await requireRequestContext('client')
  // FLOW-SPEED-001: the Flows pages then open at once, also the first time.
  const [view] = await Promise.all([
    homeDashboardRead(context),
    keepFlowsReady(context)
  ])
  return <HomeOverview view={view} savings={savings} />
}

async function Savings() {
  const context = await requireRequestContext('client')
  const view = await audiencesReadModel(context)
  if (
    view.state === 'reading' ||
    (view.state === 'ready' && !view.sample) ||
    (view.state === 'unavailable' && view.retry)
  )
    readCustomerInsightsSoon(createServiceClient(), context.tenantId)
  return <KlaviyoSavings view={view} owner={context.tenantRole === 'owner'} />
}
