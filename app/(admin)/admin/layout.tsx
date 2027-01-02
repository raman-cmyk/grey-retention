import { AdminNavProvider } from '@/components/gros/admin-nav-live'
import { readAdminNav } from '@/features/admin-console/nav-data'
import { requireRequestContext } from '@/features/auth/application/request-context'

/**
 * The platform admin pages (UI-ADM): a platform admin only, and no old
 * AppShell around them; each page draws the GROS admin bar itself. The
 * menu's counts and stores are read beside the page, not before it.
 */
export default async function AdminLayout({
  children
}: {
  children: React.ReactNode
}) {
  await requireRequestContext('admin')
  return <AdminNavProvider data={readAdminNav()}>{children}</AdminNavProvider>
}
