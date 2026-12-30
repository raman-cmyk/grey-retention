import type { Metadata, Route } from 'next'
import { notFound } from 'next/navigation'
import { AdminPage } from '@/components/gros/admin-nav'
import { ButtonLink } from '@/components/gros/button'
import { FlowTemplateEditor } from '@/features/admin-console/flow-template-editor'
import { NewFlowTemplate } from '@/features/admin-console/flow-templates-screen'
import { adminAlsoMember } from '@/features/auth/application/admin-member'
import { requireRequestContext } from '@/features/auth/application/request-context'
import {
  cardLimits,
  originalCards,
  ownKey
} from '@/features/journey/template-library'
import { readTemplateLibrary } from '@/features/journey/template-library-read'
import { createClient } from '@/lib/supabase/server'

export const metadata: Metadata = { title: 'New flow template' }

/**
 * FLOW-TEMPLATES-001: a new template, from what starts it (`start`, with
 * GROS's own messages to begin with) or as a copy of another one (`copy`).
 */
export default async function NewFlowTemplatePage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const context = await requireRequestContext('admin')
  if (context.adminRole !== 'super_admin') notFound()
  const { start, copy } = await searchParams
  const db = await createClient()
  if (!db) throw new Error('No database client')
  const [library, member] = await Promise.all([
    typeof copy === 'string' ? readTemplateLibrary(db) : [],
    adminAlsoMember()
  ])
  const copied = library.find((t) => t.key === copy)?.card
  const started =
    typeof start === 'string' ? originalCards.get(start) : undefined
  const card = copied
    ? { ...copied, name: `${copied.name} copy`.slice(0, cardLimits.name) }
    : started && { ...started, name: '' }
  return (
    <AdminPage
      current="flow-templates"
      title="New template"
      member={member}
      hideHeading={false}
    >
      <div>
        <ButtonLink
          href={
            (card && !copied
              ? '/admin/flow-templates/new'
              : '/admin/flow-templates') as Route
          }
          label={card && !copied ? 'Another start' : 'All templates'}
          kind="outline"
        />
      </div>
      {card ? (
        <FlowTemplateEditor
          template={{
            key: ownKey(crypto.randomUUID()),
            card,
            revision: 0,
            changed: true,
            own: true
          }}
          isSuper
        />
      ) : (
        <NewFlowTemplate />
      )}
    </AdminPage>
  )
}
