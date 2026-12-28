import type { Metadata } from 'next'
import { notFound } from 'next/navigation'
import { z } from 'zod'
import { ActionAnswers } from '@/components/gros/action'
import { ButtonLink } from '@/components/gros/button'
import { AppPage } from '@/components/gros/nav'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { designPack } from '@/features/design-packs/data'
import { PackGallery } from '@/features/design-packs/gallery'
import { emailCount } from '@/features/design-packs/model'
import { ChooseDesigns } from '@/features/journey/pack-screen'
import { chosenPack } from '@/features/journey/pack-store'
import { designHref } from '@/features/journey/parts'
import { createClient } from '@/lib/supabase/server'
import { createServiceClient } from '@/lib/supabase/service'

export const metadata: Metadata = { title: 'Design pack' }
/** Signed pictures and one store's own choice: never made at build time. */
export const dynamic = 'force-dynamic'

/** PACK-001: every email of one design pack, and Choose. */
export default async function DesignPackEmailsPage({
  params
}: {
  params: Promise<{ packId: string }>
}) {
  const context = await requireRequestContext('client')
  const { packId } = await params
  const [db, service] = [await createClient(), createServiceClient()]
  if (!db || !service || !z.uuid().safeParse(packId).success) notFound()
  const [pack, choice] = await Promise.all([
    designPack(service, packId),
    chosenPack(db, context.tenantId)
  ])
  const mine = choice.designs?.id === packId
  // A hidden pack is only for the stores that already chose it.
  if (!pack || (!pack.published && !mine)) notFound()
  const owner = context.tenantRole === 'owner'
  return (
    <AppPage current="flows" title={pack.name}>
      <ActionAnswers first>
        <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
          <div className="flex min-w-0 items-center gap-[var(--space-4)]">
            <ButtonLink
              href={designHref}
              label="Back"
              kind="outline"
              size="row"
            />
            <div className="min-w-0">
              <h2 className="type-title break-words">{pack.name}</h2>
              <p className="type-caption break-words text-[var(--stone)]">
                {[emailCount(pack.emails.length), pack.note]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>
          <ChooseDesigns
            pack={pack}
            mine={mine}
            can={owner && !choice.failed}
          />
        </div>
        <PackGallery emails={pack.emails} owner={owner} />
      </ActionAnswers>
    </AppPage>
  )
}
