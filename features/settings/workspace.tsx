'use client'

import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import {
  CircleHelp,
  Coins,
  History,
  Plug,
  Settings2,
  ShieldCheck,
  Users
} from 'lucide-react'
import {
  sectionForAnchor,
  settingsSectionOf,
  settingsSections,
  type SettingsSection
} from './sections'

const icons = {
  general: Settings2,
  campaigns: ShieldCheck,
  connections: Plug,
  team: Users,
  credits: Coins,
  activity: History,
  help: CircleHelp
}

export type SettingsPanel = { id: SettingsSection; content: ReactNode }

/** Section changes are immediate and keep mounted forms and their pending edits. */
export function SettingsWorkspace({
  panels,
  initialSection = 'general'
}: {
  panels: SettingsPanel[]
  initialSection?: SettingsSection
}) {
  const available = new Set(panels.map((panel) => panel.id))
  const valid = (id: SettingsSection | null) =>
    id && available.has(id) ? id : 'general'
  const [active, setActive] = useState<SettingsSection>(valid(initialSection))
  const availableIds = panels.map((panel) => panel.id).join(',')

  useEffect(() => {
    const ids = new Set(availableIds.split(','))
    const sync = () => {
      const params = new URLSearchParams(window.location.search)
      const selected =
        sectionForAnchor(window.location.hash) ??
        settingsSectionOf(params.get('section')) ??
        initialSection
      setActive(ids.has(selected) ? selected : 'general')
      if (window.location.hash && sectionForAnchor(window.location.hash)) {
        requestAnimationFrame(() => {
          const target = document.getElementById(window.location.hash.slice(1))
          if (target && !target.closest('[hidden]'))
            target.scrollIntoView({ block: 'start' })
        })
      }
    }
    sync()
    window.addEventListener('popstate', sync)
    window.addEventListener('hashchange', sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener('hashchange', sync)
    }
  }, [initialSection, availableIds])

  const select = (
    event: MouseEvent<HTMLAnchorElement>,
    id: SettingsSection
  ) => {
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return
    event.preventDefault()
    const navigationLink = event.currentTarget
    if (id === active && !window.location.hash) return
    const url = new URL(window.location.href)
    url.searchParams.set('section', id)
    url.hash = ''
    window.history.pushState(null, '', `${url.pathname}${url.search}`)
    setActive(id)
    requestAnimationFrame(() => {
      if (document.activeElement !== navigationLink) return
      document
        .getElementById(`settings-title-${id}`)
        ?.focus({ preventScroll: true })
    })
  }

  return (
    <div className="grid items-start gap-6 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-8">
      <aside className="min-w-0 lg:sticky lg:top-6">
        <nav
          aria-label="Settings sections"
          className="flex gap-1 overflow-x-auto pb-1 lg:flex-col lg:overflow-visible"
        >
          {settingsSections
            .filter((section) => available.has(section.id))
            .map(({ id, label }) => {
              const Icon = icons[id]
              return (
                <a
                  key={id}
                  href={`/settings?section=${id}`}
                  aria-current={active === id ? 'page' : undefined}
                  onClick={(event) => select(event, id)}
                  className={`type-body flex min-h-12 shrink-0 items-center gap-3 rounded-[var(--radius-md)] px-4 py-3 focus-visible:outline-2 focus-visible:outline-offset-2 lg:w-full ${active === id ? 'bg-[var(--white)] font-semibold text-[var(--forest)]' : 'text-[var(--stone)] hover:bg-[var(--white)] hover:text-[var(--ink)]'}`}
                >
                  <Icon size={19} strokeWidth={1.75} aria-hidden />
                  <span className="whitespace-nowrap">{label}</span>
                </a>
              )
            })}
        </nav>
      </aside>
      <div className="min-w-0">
        {panels.map(({ id, content }) => (
          <div
            key={id}
            hidden={active !== id}
            aria-labelledby={`settings-title-${id}`}
            role="region"
            data-settings-section={id}
            // Credits draws its own cards (CREDITS-002).
            className={
              id === 'credits'
                ? undefined
                : 'rounded-[var(--radius-lg)] bg-[var(--white)] p-6 md:p-8'
            }
          >
            <h2
              id={`settings-title-${id}`}
              tabIndex={-1}
              className={
                id === 'credits'
                  ? 'sr-only'
                  : 'type-heading mb-8 text-[1.65rem] outline-none'
              }
            >
              {settingsSections.find((section) => section.id === id)?.label}
            </h2>
            {content}
          </div>
        ))}
      </div>
    </div>
  )
}
