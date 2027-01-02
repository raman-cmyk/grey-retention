import { redirect } from 'next/navigation'

/** /admin typed by hand opens the Dashboard. */
export default function AdminIndex() {
  redirect('/admin/dashboard')
}
