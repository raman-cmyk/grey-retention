import type { Metadata } from 'next'
import Link from 'next/link'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { connectorOrigin } from '@/features/client-design/config'
import { claudeClientId, mcpPath } from '@/features/client-design/oauth'
import { createServiceClient } from '@/lib/supabase/service'
import { designDb } from '@/features/client-design/store'

export const metadata: Metadata = { title: 'Claude design connector' }
export const dynamic = 'force-dynamic'

const scheduledTask = `You are the GROS email designer for my store. Use Opus where available.
1. Call get_pending_jobs on the GROS connector. Stop if there are no jobs.
2. For each job, claim_job, get_job and get_design_playbook with its job ID.
3. Follow the playbook. Register each image URL through add_asset. Use the catalog if there is no image tool.
4. Call submit_design with the current version and lease. Fix specific QA failures and resubmit at most twice. Report problems that remain.
5. Call push_to_klaviyo only after QA passes. Respect any owner approval state.`

export default async function ClaudeSettings() {
  const context = await requireRequestContext('client')
  const origin = connectorOrigin()
  const service =
    context.tenantRole === 'owner' && process.env.AUTH_MODE !== 'demo'
      ? createServiceClient()
      : null
  const connected = service
    ? await designDb(service)
        .from('client_design_credentials')
        .select('last_seen_at,refresh_expires')
        .eq('tenant_id', context.tenantId)
        .eq('actor_id', context.userId)
        .is('revoked_at', null)
        .gt('refresh_expires', new Date().toISOString())
        .order('last_seen_at', { ascending: false, nullsFirst: false })
        .limit(1)
        .maybeSingle()
    : null
  return (
    <AppPage current="settings" title="Claude design connector">
      <main className="mx-auto grid max-w-3xl gap-8 px-6 py-10">
        <Link href="/settings?section=connections" className="underline">
          Back to connections
        </Link>
        <header className="grid gap-2">
          <h1 className="text-3xl">Claude design connector</h1>
          <p>Build GROS email designs in the Claude account you connect.</p>
        </header>
        {context.tenantRole !== 'owner' ? (
          <p>A workspace owner can connect Claude.</p>
        ) : !origin ? (
          <p>The connector URL is waiting for deployment configuration.</p>
        ) : (
          <>
            <section className="grid gap-3">
              <h2 className="text-xl">Connect your account</h2>
              <p>
                {connected?.data
                  ? connected.data.last_seen_at
                    ? `Last job check ${new Date(connected.data.last_seen_at).toLocaleString('en-US', { timeZone: context.timezone })}`
                    : 'Connected. Waiting for the first job check.'
                  : 'Claude has not connected to this workspace yet.'}
              </p>
              <p>
                Add a custom connector in Claude. Choose OAuth and use your own
                OAuth client.
              </p>
              <dl className="grid gap-2">
                <dt>Connector URL</dt>
                <dd>
                  <input
                    readOnly
                    aria-label="Connector URL"
                    className="w-full rounded border px-3 py-2 font-mono"
                    value={origin + mcpPath}
                  />
                </dd>
                <dt>Client ID</dt>
                <dd>
                  <code>{claudeClientId}</code>
                </dd>
              </dl>
              <p>
                Sign in as a GROS workspace owner and approve access to your
                design jobs.
              </p>
            </section>
            <section className="grid gap-3">
              <h2 className="text-xl">Run the designer</h2>
              <p>
                Queue a reference using Steal this design. In Claude, ask it to
                run the GROS job ID shown on the campaign.
              </p>
              <p>
                For recurring builds, add the prompt below to a Claude task at
                6:07 AM and 2:07 PM in your store timezone.
              </p>
              <textarea
                className="min-h-56 w-full rounded border p-3 font-mono"
                aria-label="Claude task prompt"
                readOnly
                value={scheduledTask}
              />
            </section>
          </>
        )}
      </main>
    </AppPage>
  )
}
