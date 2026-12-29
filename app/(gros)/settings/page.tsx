import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { buyingFor } from '@/features/credits/buying'
import { readCredits, readCreditUsage } from '@/features/credits/data'
import { flowSendingView } from '@/features/journey/sending'
import { settingsPageModel } from '@/features/settings/page-model'
import { SettingsScreen } from '@/features/settings/screen'
import { settingsSectionOf } from '@/features/settings/sections'

export const metadata: Metadata = { title: 'Settings' }

/** Settings (UI-SETa): replaces the old Settings page. */
export default async function SettingsPage({
  searchParams
}: {
  searchParams: Promise<{
    section?: string | string[]
    support?: string | string[]
    requests?: string | string[]
    connection?: string | string[]
    credits?: string | string[]
    session?: string | string[]
  }>
}) {
  const [context, params] = await Promise.all([
    requireRequestContext('client'),
    searchParams
  ])
  const { section, support, requests, connection, session } = params
  const notice = params.credits
  // FLOW-104: the Smart Sending switch shows once GROS saves flows in
  // Klaviyo (the owner's switch); before that the page is as it was.
  const [view, credits, usage, buying, flows] = await Promise.all([
    settingsPageModel(context, new Date(), {
      allSupport: support === 'all',
      allRequests: requests === 'all'
    }),
    readCredits(context),
    readCreditUsage(context),
    buyingFor(context),
    flowSendingView(context.tenantId, context.tenantRole === 'owner')
  ])
  // Show older (UI-SETd): ?support=all lists every support thread, and
  // ?requests=all every feature request.
  return (
    <SettingsScreen
      flows={flows}
      initialSection={
        settingsSectionOf(section) ??
        (connection
          ? 'connections'
          : support === 'all' || requests === 'all'
            ? 'help'
            : 'general')
      }
      connection={typeof connection === 'string' ? connection : undefined}
      view={view}
      // Credits (GROS-CREDITS-001) are for the owner and managers.
      credits={
        context.tenantRole === 'staff' || view.demo
          ? undefined
          : {
              credits,
              usage,
              buying,
              timezone: context.timezone,
              notice: typeof notice === 'string' ? notice : undefined,
              session: typeof session === 'string' ? session : undefined
            }
      }
    />
  )
}
