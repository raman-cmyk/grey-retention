import type { Metadata, Route } from 'next'
import { redirect } from 'next/navigation'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { readUseUpload } from '@/features/competitors/email-uploads/use-read'
import { readUseEmail } from '@/features/competitors/inspiration/use-read'
import { UseEmailScreen } from '@/features/competitors/inspiration/use-screen'
import { inspirationUseView } from '@/features/competitors/inspiration/use-view'
import { createClient } from '@/lib/supabase/server'
import { readReferenceOriginal } from '@/features/campaign-workspace/reference-layout'
import { ReferenceReplicaScreen } from '@/features/email-replica/start-screen'
import { originalPreviewHtml } from '@/features/competitors/inbox/original-preview-html'

export const metadata: Metadata = { title: 'Use this design' }

const id = z.string().max(100).optional()

// Create email builds the email after its reply, as on the Plan.
export const maxDuration = 120

/**
 * "Use this design". With an Inspiration email chosen (`reference`, UI-USE,
 * owner decision of 24 Nov): which planned email of the current plan to
 * make with it, Copy or Remix, and Create email, which opens the email's
 * own page. With one of the workspace's own uploads (`upload`), the same.
 * Anything else opens Inspiration.
 */
export default async function UseDesignPage({
  searchParams
}: {
  searchParams: Promise<{
    reference?: string | string[]
    upload?: string | string[]
  }>
}) {
  const params = await searchParams
  const reference = id.safeParse(params.reference).data
  const upload = id.safeParse(params.upload).data
  // DES-ENGINE-003b: one of the workspace's own uploaded emails.
  if (upload && !reference) {
    const context = await requireRequestContext('client')
    const chosen = z.uuid().safeParse(upload)
    return (
      <UseEmailScreen
        view={inspirationUseView(
          await readUseUpload(context, chosen.success ? chosen.data : null)
        )}
        timezone={context.timezone}
      />
    )
  }
  if (reference) {
    const context = await requireRequestContext('client')
    const chosen = z.uuid().safeParse(reference)
    const db = await createClient()
    // Keep the deterministic sample build journey; reference replication
    // deliberately refuses to present a sample business as the real brand.
    const sample =
      db && chosen.success
        ? await db
            .from('competitor_emails')
            .select('synthetic')
            .eq('id', chosen.data)
            .maybeSingle()
        : null
    if (sample?.data?.synthetic)
      return (
        <UseEmailScreen
          view={inspirationUseView(
            await readUseEmail(context, chosen.success ? chosen.data : null)
          )}
          timezone={context.timezone}
        />
      )
    const original =
      db && chosen.success
        ? await readReferenceOriginal(db, context.tenantId, chosen.data)
        : null
    return (
      <ReferenceReplicaScreen
        reference={
          original
            ? {
                id: original.id,
                subject: original.subject,
                html: originalPreviewHtml(original.html)
              }
            : null
        }
        owner={context.tenantRole === 'owner'}
      />
    )
  }
  // Anything else (no email chosen, or an old link to the draft form):
  // Inspiration, where the owner picks an email to use.
  redirect('/inspiration' as Route)
}
