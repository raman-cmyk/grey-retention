import type { Metadata, Route } from 'next'
import { redirect } from 'next/navigation'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readFooterBrand } from '@/features/brand-footer/data'
import { setupReadModel } from '@/features/onboarding/flow'
import { setupDestination } from '@/features/onboarding/flow-model'
import { setupRivals } from '@/features/onboarding/rivals'
import { SetupScreen } from '@/features/onboarding/setup-screen'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Set up your store' }

/**
 * Onboarding (UI-ONBb..e): opens the step that is Now, or a done one asked
 * for. Once finished with every step still done, `/setup` alone goes to
 * Home; a step asked for still opens.
 */
export default async function SetupPage({
  searchParams
}: {
  searchParams: Promise<{ step?: string | string[] }>
}) {
  const context = await requireRequestContext('client')
  const [{ step }, view] = await Promise.all([
    searchParams,
    setupReadModel(context)
  ])
  const asked = typeof step === 'string' ? step : null
  const place = view.flow ? setupDestination(view.flow, asked) : 'store'
  if (place === 'home') redirect('/home' as Route)
  const rivals = place === 'rivals' ? await setupRivals(context) : null
  const db = place === 'footer' ? await createClient() : null
  const footer = db
    ? await readFooterBrand(db, context.tenantId).catch(() => null)
    : null
  return (
    <SetupScreen view={view} place={place} rivals={rivals} footer={footer} />
  )
}
