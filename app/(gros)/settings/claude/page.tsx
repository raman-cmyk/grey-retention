import type { Metadata } from 'next'
import Link from 'next/link'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { canGenerateClientBackground } from '@/features/client-design/background'
import { connectorOrigin } from '@/features/client-design/config'
import { claudeClientId, mcpPath } from '@/features/client-design/oauth'
import { createServiceClient } from '@/lib/supabase/service'
import { designDb } from '@/features/client-design/store'
import { stealEmailDesignSkillName } from '@/features/client-design/skill'

export const metadata: Metadata = { title: 'Claude design connector' }
export const dynamic = 'force-dynamic'

const scheduledTask = `Use my installed ${stealEmailDesignSkillName} skill for all GROS reference jobs.
1. Call get_pending_jobs on the GROS connector. Stop if there are no jobs.
2. Load SKILL.md and references/prompt-pack-v9.md from that skill and compute the SHA-256 of each file.
3. For each job, call claim_job, get_job and get_design_playbook. Inspect the full-height reference screenshot. Choose an original campaign from the brand brief, current products and eligible offers. Call review_copy before layout when required. Follow the skill's mapping, artwork and build steps using the brand's registered assets.
4. Call preview_design and compare the whole mobile render to the complete reference. Fix any major differences and review the images for claims.
5. Call submit_design with the skill review and exact reference and preview hashes. If an essential asset or QA issue remains, use submit_design with review_note to save the best available draft for review in GROS.`

export default async function ClaudeSettings() {
  const context = await requireRequestContext('client')
  const origin = connectorOrigin()
  const service =
    context.tenantRole === 'owner' && process.env.AUTH_MODE !== 'demo'
      ? createServiceClient()
      : null
  const [connected, geminiBackgroundAvailable] = service
    ? await Promise.all([
        designDb(service)
          .from('client_design_credentials')
          .select('last_seen_at,refresh_expires')
          .eq('tenant_id', context.tenantId)
          .eq('actor_id', context.userId)
          .is('revoked_at', null)
          .gt('refresh_expires', new Date().toISOString())
          .order('last_seen_at', { ascending: false, nullsFirst: false })
          .limit(1)
          .maybeSingle(),
        canGenerateClientBackground(service, context.tenantId)
      ])
    : [null, false]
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
                {geminiBackgroundAvailable
                  ? 'GROS Gemini backgrounds are available for this workspace.'
                  : 'GROS Gemini backgrounds are unavailable for this workspace.'}
              </p>
              <p>
                Enable <code>{stealEmailDesignSkillName}</code> in Claude. Queue
                a reference in GROS and copy the Claude prompt from the
                campaign.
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
