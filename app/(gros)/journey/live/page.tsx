import type { Metadata, Route } from 'next'
import { redirect } from 'next/navigation'

export const metadata: Metadata = { title: 'Flows' }

/** FLOW-ONE-001: Live flows is part of Flows now; old addresses still work. */
export default async function LiveFlowsPage({
  searchParams
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}) {
  const asked = await searchParams
  const query = new URLSearchParams(
    ['days', 'show', 'find'].flatMap((key) => {
      const value = asked[key]
      return typeof value === 'string' ? [[key, value]] : []
    })
  ).toString()
  redirect(`/journey${query ? `?${query}` : ''}` as Route)
}
