'use client'

import { useState } from 'react'
import type { Route } from 'next'
import { Plane, X } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import type { ChatItem } from './read-model'

/** Fewer than this are seen at a glance. */
const searchFrom = 8

/**
 * ASK-CHAT-001: his past chats, always in view left of the chat. With an
 * email or a plan open, or on a narrow screen, "Past chats" opens them.
 */
export function PastChats({
  chats,
  open,
  base,
  shown,
  narrow,
  autopilot,
  onClose
}: {
  chats: readonly ChatItem[]
  /** The chat he reads. */
  open?: string
  base: string
  /** He pressed "Past chats". */
  shown: boolean
  /** Something else needs the room. */
  narrow: boolean
  /** The store is on Autopilot: its steps are the first chat. */
  autopilot: boolean
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const words = search.trim().toLowerCase()
  const found = words
    ? chats.filter((c) => c.title.toLowerCase().includes(words))
    : chats
  const days = found.reduce<{ day: string; chats: ChatItem[] }[]>((all, c) => {
    const day = c.day ?? ''
    const last = all.at(-1)
    if (last?.day === day) last.chats.push(c)
    else all.push({ day, chats: [c] })
    return all
  }, [])
  return (
    <aside
      aria-label="Past chats"
      className={`w-[260px] shrink-0 flex-col border-r border-[var(--line)] bg-[#fafbf7] ${
        shown
          ? 'absolute inset-y-0 left-0 z-30 flex'
          : narrow
            ? 'hidden'
            : 'hidden xl:flex'
      }`}
    >
      <div className="flex min-h-16 items-center justify-between px-5">
        <h2 className="text-sm font-semibold">Past chats</h2>
        {shown ? (
          <button
            type="button"
            aria-label="Close past chats"
            onClick={onClose}
            className="rounded-lg p-1.5 hover:bg-[var(--mist)]"
          >
            <X size={16} aria-hidden />
          </button>
        ) : null}
      </div>
      {chats.length >= searchFrom ? (
        <div className="px-4 pb-3">
          <input
            type="search"
            aria-label="Search past chats"
            placeholder="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-xl border border-[var(--line)] bg-white px-3 text-sm"
          />
        </div>
      ) : null}
      <nav
        aria-label="Conversations"
        className="min-h-0 flex-1 overflow-y-auto px-2 pb-3"
      >
        {autopilot ? (
          <Link
            href={base as Route}
            onClick={onClose}
            aria-current={open ? undefined : 'page'}
            className={`mb-3 flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-sm font-semibold hover:bg-[var(--mist)] ${open ? '' : 'bg-[var(--lime-soft)]'}`}
          >
            <Plane size={16} aria-hidden />
            Autopilot
          </Link>
        ) : null}
        {days.map((group, i) => (
          <section key={`${group.day}-${i}`} className="mb-3">
            {group.day ? (
              <h3 className="px-3 py-1.5 text-xs text-[var(--stone)]">
                {group.day}
              </h3>
            ) : null}
            <ul>
              {group.chats.map((c) => (
                <li key={c.id}>
                  <Link
                    href={`${base}?chat=${c.id}` as Route}
                    aria-current={open === c.id ? 'page' : undefined}
                    className={`flex items-baseline gap-2 rounded-xl px-3 py-2 text-sm hover:bg-[var(--mist)] ${open === c.id ? 'bg-[var(--lime-soft)] font-medium' : ''}`}
                  >
                    <span className="min-w-0 flex-1 truncate" title={c.title}>
                      {c.title}
                    </span>
                    {c.shared ? (
                      <span className="text-xs text-[var(--stone)]">
                        Shared
                      </span>
                    ) : null}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {found.length || (autopilot && !words) ? null : (
          <p className="px-3 text-sm leading-6 text-[var(--stone)]">
            {words ? 'No chat with these words.' : 'Your chats show up here.'}
          </p>
        )}
      </nav>
      <Link
        href={'/gros/work' as Route}
        className="border-t border-[var(--line)] px-5 py-4 text-sm font-medium"
      >
        Saved work
      </Link>
    </aside>
  )
}
