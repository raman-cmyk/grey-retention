import type { Metadata } from 'next'
import { redirect } from 'next/navigation'
import { packHref } from '@/features/journey/parts'

export const metadata: Metadata = { title: 'Design pack' }

/** PACK-002: a pack opens on the Design pack page itself; old links go there. */
export default async function DesignPackEmailsPage({
  params
}: {
  params: Promise<{ packId: string }>
}) {
  redirect(packHref((await params).packId))
}
