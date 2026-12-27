import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { EmptyState } from '@/components/gros/states'

/**
 * An admin page that is not there (AUD-FIX-001): a store, popup template or
 * prompt that was removed or never existed. The admin menu stays, and one
 * button leads back to the admin dashboard, not the client Home.
 */
export default function AdminNotFound() {
  return (
    <AdminPage title="Not found">
      <EmptyState
        title="Page not found"
        action={
          <ButtonLink href="/admin/dashboard" label="Back to dashboard" />
        }
      />
    </AdminPage>
  )
}
