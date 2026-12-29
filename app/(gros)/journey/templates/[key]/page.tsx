import type { Metadata } from 'next'
import { notFound, redirect } from 'next/navigation'
import { addHref } from '@/features/journey/parts'
import { templateOf } from '@/features/journey/templates'

export const metadata: Metadata = { title: 'Flows' }

/** FLOW-ONE-001: one template opens in the window on Flows. */
export default async function FlowTemplatePage({
  params
}: {
  params: Promise<{ key: string }>
}) {
  const template = templateOf((await params).key)
  if (!template) notFound()
  redirect(addHref(template.key))
}
