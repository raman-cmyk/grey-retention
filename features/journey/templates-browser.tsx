'use client'

import { Search } from 'lucide-react'
import type { Route } from 'next'
import { useSearchParams } from 'next/navigation'
import { useState, type ReactNode } from 'react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { cn } from '@/lib/utils'
import styles from './journey.module.css'
import {
  isTemplateGroup,
  templateGroups,
  type TemplateGroup
} from './template-groups'

export type TemplateCard = {
  key: string
  group: TemplateGroup
  /** Every word an owner may look for, in lower case. */
  words: string
  card: ReactNode
}

const templatesHref = '/journey/templates'
const kinds = [[null, 'All'] as const, ...templateGroups]

/**
 * FLOW-LIB-002: the kinds of flow in a menu on the left and a search at the
 * top right. Both choose from the cards already on the page, so neither
 * waits for Klaviyo. A search looks through every kind.
 */
export function TemplatesBrowser({
  head,
  problem,
  cards
}: {
  /** What stands at the left of the search: the tabs of Flows. */
  head: ReactNode
  problem: ReactNode
  cards: TemplateCard[]
}) {
  const [search, setSearch] = useState('')
  const kind = useSearchParams().get('kind')
  const words = search.toLowerCase().split(/\s+/).filter(Boolean)
  const group = !words.length && isTemplateGroup(kind) ? kind : null
  const shown = cards.filter((c) =>
    words.length
      ? words.every((word) => c.words.includes(word))
      : !group || c.group === group
  )
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {head}
        <label className={styles.search}>
          <Search aria-hidden size={20} strokeWidth={2} />
          <input
            type="search"
            aria-label="Search templates"
            placeholder="Search templates"
            maxLength={100}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            className="type-body"
          />
        </label>
      </div>
      {problem}
      <div className={styles.library}>
        <nav aria-label="Kind of flow" className={styles.kinds}>
          {kinds.map(([key, name]) => {
            const href = (
              key ? `${templatesHref}?kind=${key}` : templatesHref
            ) as Route
            return (
              <Link
                key={name}
                href={href}
                prefetch={false}
                aria-current={key === group ? 'true' : undefined}
                onNavigate={(event) => {
                  event.preventDefault()
                  setSearch('')
                  window.history.pushState(null, '', href)
                }}
                className={cn(
                  'type-body',
                  key === group && 'font-semibold',
                  styles.kind
                )}
              >
                {name}
              </Link>
            )
          })}
        </nav>
        <div className="min-w-0">
          <p role="status" className={shown.length ? 'sr-only' : 'type-body'}>
            {shown.length
              ? words.length
                ? `${shown.length} found`
                : ''
              : `No template matches “${search.trim()}”`}
          </p>
          <ul className={styles.cards}>
            {shown.map((c) => (
              <li key={c.key} className={styles.template}>
                {c.card}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </>
  )
}
