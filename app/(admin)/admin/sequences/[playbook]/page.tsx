import type { Metadata, Route } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { SequenceCardEditor } from '@/features/admin-console/sequence-card-editor'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { playbooks } from '@/features/campaign-workspace/playbooks'
import { readSequenceCards } from '@/features/campaign-workspace/sequence-cards-read'
import { createClient } from '@/lib/supabase/server'
import '@/app/styles/sequence-cards.css'

export const metadata: Metadata = { title: 'Sequence card' }

/** SEQ-CARDS: one card's editor. */
export default async function AdminSequencePage({
  params
}: {
  params: Promise<{ playbook: string }>
}) {
  const context = await requireRequestContext('admin')
  const { playbook: id } = await params
  const playbook = playbooks.find((p) => p.id === id)
  if (!playbook) notFound()
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [{ cards }, member] = await Promise.all([
    readSequenceCards(db),
    adminAlsoMember()
  ])
  const card = cards.find((c) => c.id === id)
  if (!card) notFound()
  return (
    <AdminPage
      current="sequences"
      title={playbook.name}
      member={member}
      hideHeading={false}
    >
      <div>
        <ButtonLink
          href={'/admin/sequences' as Route}
          label="All cards"
          kind="outline"
        />
      </div>
      <SequenceCardEditor
        card={card}
        sequence={playbook.name}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
