import type { Metadata } from 'next'
import { defaultAssistant } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { BrandNote } from '@/features/gros/brand-note'
import { validDraft, validMessageCursor } from '@/features/gros/params'
import { askReadModel } from '@/features/gros/read-model'
import { readAutopilot } from '@/features/autopilot/service'
import { createClient } from '@/lib/supabase/server'
import { AskScreen } from '@/features/gros/screen'
import { referenceCampaignQuestion } from '@/features/email-replica/assistant-context'
import '@/app/styles/campaigns.css'
import '@/app/styles/campaigns-reference.css'
import '@/app/styles/campaign-modals.css'

export const metadata: Metadata = { title: `Ask ${defaultAssistant}` }
export const maxDuration = 120

/**
 * Ask GROS (UI-ASK): replaces the old chat page at the same address. The
 * `chat` and `before` parameters are checked before any read.
 */
export default async function AskPage({
  searchParams
}: {
  searchParams: Promise<{
    chat?: string | string[]
    before?: string | string[]
    ask?: string | string[]
    connection?: string
    campaign?: string | string[]
    edit?: string | string[]
  }>
}) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const db = await createClient()
  const [view, campaignQuestion, autopilot] = await Promise.all([
    askReadModel(context, {
      chat: params.chat,
      before: validMessageCursor(params.before)
    }),
    !params.chat && params.campaign
      ? referenceCampaignQuestion(context, params.campaign, params.edit)
      : undefined,
    // The chat opens without it when this cannot be read.
    db ? readAutopilot(db, context).catch(() => null) : null
  ])
  const connectionWords: Record<string, string> = {
    'mcp-connected':
      'Klaviyo MCP is connected. Your assistant can now use its account tools.',
    'mcp-failed':
      'Klaviyo MCP could not connect. Try again from Workspace context. Your existing Klaviyo API connection is still available.',
    'mcp-cancelled':
      'Klaviyo MCP authorization was cancelled. Your existing connections are unchanged.',
    'mcp-account-mismatch':
      'Choose the same Klaviyo account already connected to this workspace, then try again.',
    'klaviyo-required':
      'Connect your brand’s Klaviyo account in Settings before adding MCP.'
  }
  return (
    <AskScreen
      view={view}
      autopilot={autopilot}
      draft={
        params.chat ? undefined : (campaignQuestion ?? validDraft(params.ask))
      }
      brandNote={
        <>
          {params.connection && connectionWords[params.connection] ? (
            <p role="status" className="mb-4 text-sm">
              {connectionWords[params.connection]}
            </p>
          ) : null}
          <BrandNote
            tenantId={context.tenantId}
            action={`${defaultAssistant} answers`}
          />
        </>
      }
    />
  )
}
