import type { Route } from 'next'
import { redirect } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { confirmPayment } from '@/features/credits/purchase'

/**
 * GROS-CREDITS-001: notices link here (a notice's link holds no `?section=`),
 * and the payment page sends the buyer back here with its `?session=`.
 */
export default async function CreditsPage({
  searchParams
}: {
  searchParams: Promise<{ session?: string | string[] }>
}) {
  await requireRequestContext('client')
  const { session } = await searchParams
  if (typeof session !== 'string') redirect('/settings?section=credits')
  redirect(
    (await confirmPayment(session)) === 'added'
      ? '/settings?section=credits&credits=added'
      : (`/settings?section=credits&credits=checking&session=${encodeURIComponent(session)}` as Route)
  )
}
