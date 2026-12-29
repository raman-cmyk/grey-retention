import type { Metadata } from 'next'
import { AdminPage } from '@/components/gros/admin-nav'
import { SequenceCardsScreen } from '@/features/admin-console/sequence-cards-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readSequenceCards } from '@/features/campaign-workspace/sequence-cards-read'
import { createClient } from '@/lib/supabase/server'
import '@/app/styles/sequence-cards.css'

export const metadata: Metadata = { title: 'Sequence cards' }

/** SEQ-CARDS: the campaign sequence cards every store sees. */
export default async function AdminSequencesPage() {
  const context = await requireRequestContext('admin')
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [{ cards, first }, member] = await Promise.all([
    readSequenceCards(db),
    adminAlsoMember()
  ])
  return (
    <AdminPage current="sequences" title="Sequence cards" member={member}>
      <SequenceCardsScreen
        cards={cards}
        first={first}
        isSuper={context.adminRole === 'super_admin'}
      />
    </AdminPage>
  )
}
