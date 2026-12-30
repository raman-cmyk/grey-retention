import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { addHref } from '@/features/journey/parts'
import { templateKeySchema } from '@/features/journey/template-library'

export const metadata: Metadata = { title: 'Flows' }

/** FLOW-ONE-001: one template opens in the window on Flows. */
export default async function FlowTemplatePage({
  params
}: {
  params: Promise<{ key: string }>
}) {
  const key = templateKeySchema.safeParse((await params).key)
  if (!key.success) notFound()
  redirect(addHref(key.data))
}
