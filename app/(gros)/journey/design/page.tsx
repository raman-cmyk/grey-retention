import type { Metadata } from 'next'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { publishedPacks } from '@/features/design-packs/data'
import { builtStore, journeyBuildOn } from '@/features/journey/built'
import { PackScreen } from '@/features/journey/pack-screen'
import { chosenPack } from '@/features/journey/pack-store'
import { BackToFlows } from '@/features/journey/parts'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'Design pack' }
/** One store's own data: never made at build time. */
export const dynamic = 'force-dynamic'

/** FLOW-105: the one look every email of the store's flows is designed in. */
export default async function DesignPackPage() {
  const context = await requireRequestContext('client')
  const db = await createClient()
  const service = createServiceClient()
  const [choice, store, designs] = await Promise.all([
    db
      ? chosenPack(db, context.tenantId)
      : { pack: null, designs: null, failed: false },
    db ? builtStore(db, context.tenantId) : { name: null },
    // Without them the page still offers the simple styles.
    service ? publishedPacks(service).catch(() => []) : []
  ])
  return (
    <AppPage current="flows" title="Design pack">
      <div>
        <BackToFlows />
      </div>
      <PackScreen
        chosen={choice.pack}
        designs={designs}
        mine={choice.designs}
        failed={choice.failed}
        owner={context.tenantRole === 'owner'}
        store={store.name ?? 'Your store'}
        buildOn={journeyBuildOn()}
      />
    </AppPage>
  )
}
