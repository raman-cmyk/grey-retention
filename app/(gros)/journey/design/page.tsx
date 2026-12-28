import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { builtStore, journeyBuildOn } from '@/features/journey/built'
import { PackScreen } from '@/features/journey/pack-screen'
import { chosenPack } from '@/features/journey/pack-store'
import { Tabs } from '@/features/journey/parts'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'Design pack' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'

/** FLOW-105: the one look every email of the store's flows is designed in. */
export default async function DesignPackPage() {
  const context = await requireRequestContext('client')
  const db = await createClient()
  const [choice, store] = db
    ? await Promise.all([
        chosenPack(db, context.tenantId),
        builtStore(db, context.tenantId)
      ])
    : [{ pack: null, failed: false }, { name: null }]
  return (
    <AppPage current="flows" title="Design pack">
      <Tabs current="design" />
      <PackScreen
        chosen={choice.pack}
        failed={choice.failed}
        owner={context.tenantRole === 'owner'}
        store={store.name ?? 'Your store'}
        buildOn={journeyBuildOn()}
      />
    </AppPage>
  )
}
