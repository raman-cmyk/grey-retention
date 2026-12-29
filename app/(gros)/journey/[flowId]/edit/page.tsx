import type { Metadata, Route } from 'next'
import { notFound, redirect } from 'next/navigation'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  LiveCheckScreen,
  LiveEditScreen
} from '@/features/journey/live-edit/edit-screen'
import { lockedWords } from '@/features/journey/live-edit/push'
import { readPushes, readDraft } from '@/features/journey/live-edit/store'
import { flowHref, Problem } from '@/features/journey/parts'
import { flowView } from '@/features/journey/read'
import { parseChoices } from '@/features/journey/sequence'
import { klaviyoWritesUnlocked } from '@/lib/env/server'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Edit flow' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'
/** A push asks Klaviyo several things in one click. */
export const maxDuration = 120

/** FLOW-EDIT-001: change a flow that is in Klaviyo by talking to GROS. */
export default async function EditLiveFlowPage({
  params,
  searchParams
}: {
  params: Promise<{ flowId: string }>
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('client')
  const [{ flowId }, { path, message, check }] = await Promise.all([
    params,
    searchParams
  ])
  const db = await createClient()
  if (context.tenantRole !== 'owner' || !db) redirect(flowHref(flowId))
  const [view, draft, pushes, claims] = await Promise.all([
    flowView(context, flowId),
    readDraft(db, context.tenantId, flowId),
    readPushes(db, context.tenantId, flowId),
    db.auth.getClaims()
  ])
  const inbox = claims.data?.claims.email ?? ''
  if (view.state === 'not_found') notFound()
  const problem =
    view.state !== 'ready'
      ? view
      : draft
        ? null
        : {
            state: 'unavailable' as const,
            reason: 'Your changes could not be read.',
            retry: true
          }
  return (
    <PageFrame
      className="gros-flows"
      bar={<TopBar current="flows" title="Edit flow" />}
    >
      {view.state === 'ready' && draft ? (
        <>
          {check ? (
            <LiveCheckScreen
              flow={view.flow}
              sample={view.sample}
              client={view.client}
              asked={message}
              draft={draft}
              inbox={inbox}
              stop={
                view.sample
                  ? 'This is sample data. Connect your own Klaviyo to push.'
                  : klaviyoWritesUnlocked()
                    ? null
                    : lockedWords
              }
            />
          ) : (
            <LiveEditScreen
              flow={view.flow}
              sample={view.sample}
              metrics={view.metrics}
              client={view.client}
              choices={parseChoices(path)}
              asked={message}
              draft={draft}
              inbox={inbox}
              pushes={pushes}
              when={
                pushes.last
                  ? new Date(pushes.last.at).toLocaleString('en-US', {
                      timeZone: context.timezone,
                      month: 'short',
                      day: 'numeric',
                      hour: 'numeric',
                      minute: '2-digit'
                    })
                  : null
              }
            />
          )}
        </>
      ) : problem ? (
        <>
          <h1 className="sr-only">Edit flow</h1>
          <Problem
            problem={problem}
            here={`/journey/${flowId}/edit` as Route}
          />
        </>
      ) : null}
    </PageFrame>
  )
}
