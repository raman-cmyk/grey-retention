import type { Metadata } from 'next'
import { ArrowLeft, ChevronDown } from 'lucide-react'
import { ButtonLink } from '@/components/gros/button'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { PageFrame, TopBar } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { canGenerateClientBackground } from '@/features/client-design/background'
import { connectorOrigin } from '@/features/client-design/config'
import { claudeClientId, mcpPath } from '@/features/client-design/oauth'
import { createServiceClient } from '@/lib/supabase/service'
import { designDb } from '@/features/client-design/store'
import { stealEmailDesignSkillName } from '@/features/client-design/skill'
import { skillHref } from '@/features/new-clients/skill-link'
import { skillUploadedAt } from '@/features/new-clients/store'
import { CopyButton } from './copy-button'

export const metadata: Metadata = { title: 'Claude design connector' }
export const dynamic = 'force-dynamic'

const scheduledTask = `Use my installed ${stealEmailDesignSkillName} skill for GROS reference jobs (type steal or one_message). Jobs of type sequence_step are messages of a flow: do not use the skill for them.
1. Call get_pending_jobs on the GROS connector. Stop if there are no jobs.
2. For a sequence_step job, call claim_job, get_design_playbook with its job ID, then get_job, and follow only that playbook to the end. Steps 3 to 6 are for the other jobs.
3. Load SKILL.md and references/prompt-pack-v9.md from that skill and compute the SHA-256 of each file.
4. For each job, call claim_job, get_job and get_design_playbook. Follow campaign_direction from GROS for the goal, angle, lead product and offer. Inspect the full-height reference screenshot. Call review_copy before layout when required. Follow the skill's mapping, artwork and build steps using the brand's registered assets.
5. Call preview_design and compare the whole mobile render to the complete reference. Fix any major differences and review the images for claims.
6. Call submit_design with the skill review and exact reference and preview hashes. Always submit, so a draft is saved every time. Use review_note only for a serious product, claim, price, offer or link problem, never for style differences. Leave the hashes out of your summary.`

export default async function ClaudeSettings() {
  const context = await requireRequestContext('client')
  const origin = connectorOrigin()
  const service =
    context.tenantRole === 'owner' && process.env.AUTH_MODE !== 'demo'
      ? createServiceClient()
      : null
  const [connected, geminiBackgroundAvailable, skill] = service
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
        canGenerateClientBackground(service, context.tenantId),
        skillUploadedAt()
      ])
    : [null, false, null]
  const isOwner = context.tenantRole === 'owner'
  const credential = connected?.data
  const lastCheck = credential?.last_seen_at
  const status = connected?.error
    ? 'Status unavailable'
    : credential
      ? 'Connected'
      : 'Not connected'

  return (
    <PageFrame
      bar={<TopBar current="settings" title="Claude design connector" />}
    >
      <div className="mx-auto w-full max-w-5xl pt-5 sm:pt-9">
        <Link
          href="/settings?section=connections"
          className="inline-flex min-h-11 items-center gap-2 rounded-sm text-sm font-semibold text-[var(--stone)] hover:text-[var(--forest)]"
        >
          <ArrowLeft aria-hidden size={16} />
          Connections
        </Link>

        <header className="mt-4 mb-7 flex flex-col gap-5 sm:mb-9 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-4xl leading-tight font-semibold sm:text-5xl">
              Claude design connector
            </h1>
            <p className="mt-2 text-[var(--stone)]">
              Build GROS email designs from your Claude account.
            </p>
          </div>
          {isOwner && origin ? (
            <div className="shrink-0 text-sm sm:text-right">
              <p className="inline-flex items-center gap-2 font-semibold">
                <span
                  aria-hidden
                  className={
                    credential
                      ? 'size-2 rounded-full bg-[var(--forest)]'
                      : 'size-2 rounded-full bg-[var(--stone)]'
                  }
                />
                {status}
              </p>
              {lastCheck ? (
                <p className="mt-1 text-[var(--stone)]">
                  Last job check{' '}
                  <time dateTime={lastCheck}>
                    {new Intl.DateTimeFormat('en-US', {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: context.timezone
                    }).format(new Date(lastCheck))}
                  </time>
                </p>
              ) : credential ? (
                <p className="mt-1 text-[var(--stone)]">
                  Waiting for the first job check
                </p>
              ) : null}
            </div>
          ) : null}
        </header>

        {!isOwner || !origin ? (
          <p className="rounded-[var(--radius-md)] bg-[var(--white)] p-6">
            {!isOwner
              ? 'Ask a workspace owner to connect Claude.'
              : 'The connector URL is waiting for deployment configuration.'}
          </p>
        ) : (
          <div className="rounded-[var(--radius-lg)] bg-[var(--white)] px-5 sm:px-8">
            <section
              aria-labelledby="claude-connection"
              className="grid gap-5 py-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] lg:gap-12"
            >
              <div>
                <h2 id="claude-connection" className="type-heading">
                  Connect Claude
                </h2>
                <p className="mt-2 text-[var(--stone)]">
                  In Claude, add a custom connector. Choose OAuth and use your
                  own OAuth client. Sign in as a GROS workspace owner to approve
                  access to design jobs.
                </p>
              </div>
              <div className="grid gap-3">
                <CopyField label="Connector URL" value={origin + mcpPath} />
                <CopyField label="Client ID" value={claudeClientId} />
              </div>
            </section>

            <section
              aria-labelledby="claude-designs"
              className="grid gap-5 border-t border-[var(--line)] py-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] lg:gap-12"
            >
              <div>
                <h2 id="claude-designs" className="type-heading">
                  Run a design
                </h2>
                <p className="mt-2 text-sm text-[var(--stone)]">
                  Gemini backgrounds{' '}
                  {geminiBackgroundAvailable ? 'available' : 'unavailable'}
                </p>
              </div>
              <div>
                <p className="text-[var(--stone)]">
                  Enable{' '}
                  <span className="font-semibold text-[var(--ink)]">
                    {stealEmailDesignSkillName}
                  </span>{' '}
                  in Claude. In GROS, queue a reference and copy the Claude
                  prompt from the campaign.
                </p>
                {skill ? (
                  <p className="mt-3 text-[var(--stone)]">
                    Not in your Claude yet?{' '}
                    <a
                      href={skillHref}
                      download
                      className="font-semibold text-[var(--forest)] underline"
                    >
                      Download the skill
                    </a>
                    , then upload it in Claude under Settings, Capabilities,
                    Skills.
                  </p>
                ) : null}
                <ButtonLink
                  href="/plan"
                  label="Open Campaigns"
                  kind={credential ? 'main' : 'outline'}
                  size="row"
                  className="mt-4"
                />
              </div>
            </section>

            <section
              aria-labelledby="claude-schedule"
              className="grid gap-5 border-t border-[var(--line)] py-6 sm:py-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.45fr)] lg:gap-12"
            >
              <div>
                <h2 id="claude-schedule" className="type-heading">
                  Recurring builds
                </h2>
                <p className="mt-2 text-[var(--stone)]">
                  Add this prompt to a Claude task at 6:07 AM and 2:07 PM in
                  your store timezone.
                </p>
              </div>
              <div className="min-w-0 self-start">
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                  <span className="text-sm font-semibold">
                    Claude task prompt
                  </span>
                  <CopyButton
                    value={scheduledTask}
                    label="Copy prompt"
                    kind="outline"
                  />
                </div>
                <details className="group mt-2">
                  <summary className="flex min-h-11 list-none items-center gap-2 rounded-sm text-sm font-semibold text-[var(--forest)] [&::-webkit-details-marker]:hidden">
                    <ChevronDown
                      aria-hidden
                      size={16}
                      className="group-open:rotate-180"
                    />
                    View prompt
                  </summary>
                  <textarea
                    aria-label="Claude task prompt"
                    className="mt-2 min-h-56 w-full resize-y rounded-[var(--radius-sm)] bg-[var(--mist)] p-3 font-mono text-xs leading-relaxed"
                    readOnly
                    value={scheduledTask}
                  />
                </details>
              </div>
            </section>
          </div>
        )}
      </div>
    </PageFrame>
  )
}

function CopyField({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center gap-2 rounded-[var(--radius-sm)] bg-[var(--mist)] py-1 pr-1 pl-3">
      <label className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">{label}</span>
        <input
          readOnly
          spellCheck={false}
          className="block w-full min-w-0 rounded-sm bg-transparent font-mono text-xs leading-6 text-[var(--ink-soft)]"
          value={value}
        />
      </label>
      <CopyButton value={value} label={`Copy ${label}`} kind="quiet" />
    </div>
  )
}
