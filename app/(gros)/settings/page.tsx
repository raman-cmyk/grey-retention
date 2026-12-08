import type { Metadata } from 'next'
import { requireRequestContext } from '@/features/auth/application/request-context'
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
  }>
}) {
  const [context, { section, support, requests, connection }] =
    await Promise.all([requireRequestContext('client'), searchParams])
  // Show older (UI-SETd): ?support=all lists every support thread, and
  // ?requests=all every feature request.
  return (
    <SettingsScreen
      initialSection={
        settingsSectionOf(section) ??
        (connection
          ? 'connections'
          : support === 'all' || requests === 'all'
            ? 'help'
            : 'general')
      }
      connection={typeof connection === 'string' ? connection : undefined}
      view={await settingsPageModel(context, new Date(), {
        allSupport: support === 'all',
        allRequests: requests === 'all'
      })}
    />
  )
}
