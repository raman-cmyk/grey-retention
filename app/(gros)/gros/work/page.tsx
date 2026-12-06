import type { Route, Metadata } from 'next'
import { z } from 'zod'
import { requireRequestContext } from '@/features/auth/application/request-context'
import { createClient } from '@/lib/supabase/server'
import { AppPage } from '@/components/gros/nav'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { workRpc } from '@/features/gros/work-store'
export const metadata: Metadata = { title: 'Saved work' }
export default async function WorkListPage() {
  const ctx = await requireRequestContext('client'),
    db = await createClient()
  if (!db) throw new Error('Saved work is unavailable.')
  const r = await workRpc(db)('gros_work_list', { t: ctx.tenantId })
  if (r.error) throw new Error('Saved work could not be read.')
  const rows = z
    .array(
      z.object({
        id: z.uuid(),
        kind: z.string(),
        title: z.string(),
        summary: z.string(),
        status: z.string()
      })
    )
    .parse(r.data)
  return (
    <AppPage current="ask" title="Saved work">
      <div className="mx-auto w-full max-w-4xl space-y-7 text-[var(--ink)]">
        <Link href="/gros" className="text-sm font-semibold underline">
          Back to Ask GROS
        </Link>
        <h1 className="text-3xl font-semibold">Saved work</h1>
        {!rows.length ? (
          <p>
            Campaigns, flows, segments and reports you create in chat will
            appear here.
          </p>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {rows.map((w) => (
              <li key={w.id} className="py-5">
                <Link href={`/gros/work/${w.id}` as Route} className="block">
                  <p className="text-sm text-[var(--stone)]">
                    {w.kind} · {w.status}
                  </p>
                  <h2 className="mt-2 text-xl font-semibold">{w.title}</h2>
                  <p className="mt-2 leading-7">{w.summary}</p>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </AppPage>
  )
}
