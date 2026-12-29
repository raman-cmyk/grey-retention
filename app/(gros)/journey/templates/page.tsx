import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { addHref } from '@/features/journey/parts'

export const metadata: Metadata = { title: 'Flows' }

/** FLOW-ONE-001: the templates are a window on Flows now. */
export default function FlowTemplatesPage() {
  redirect(addHref())
}
