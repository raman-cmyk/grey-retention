import type { Route } from 'next'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import {
  Bot,
  Building2,
  Coins,
  CreditCard,
  GalleryHorizontalEnd,
  Inbox,
  LayoutDashboard,
  LayoutGrid,
  LayoutTemplate,
  LifeBuoy,
  Mail,
  LogOut,
  Palette,
  MailCheck,
  MessageSquareCode,
  PanelTop,
  PlugZap,
  ScrollText,
  ShieldCheck,
  UserPlus,
  Users,
  Workflow,
  Wrench,
  type LucideIcon
} from 'lucide-react'
import type { ReactNode } from 'react'
import { signOut } from '@/features/auth/presentation/actions'
import { cn } from '@/lib/utils'
import { AdminFind, AdminNavCount } from './admin-nav-live'
import { LoadingSignal } from './loading-signal'
import { grosRoot } from './font'
import { Mark } from './mark'

/**
 * The platform admin's frame (UI-ADM-2, owner request of 7 Dec 2026): a
 * left sidebar instead of the members' top pill menu, "easier on the
 * eyes". The sidebar holds the mark, the admin's areas in a few plain
 * groups (the current one lime, as in the members' menu) and, at its
 * foot, Open workspace when the admin is also a member and Log out. The
 * page title sits at the top of the content column. No Ask GROS (it
 * answers about one store).
 */
export type AdminNavItem = {
  key: string
  label: string
  href: Route
  icon: LucideIcon
}
export type AdminNavGroup = {
  /** Empty: a group that needs no name (the Dashboard alone). */
  label: string
  items: AdminNavItem[]
}

export const adminNavGroups = [
  {
    label: '',
    items: [
      {
        key: 'dashboard',
        label: 'Dashboard',
        href: '/admin/dashboard',
        icon: LayoutDashboard
      }
    ]
  },
  {
    label: 'Customers',
    items: [
      {
        key: 'clients',
        label: 'Stores',
        href: '/admin/clients',
        icon: Building2
      },
      {
        key: 'new-clients',
        label: 'New clients',
        href: '/admin/new-clients' as Route,
        icon: UserPlus
      },
      {
        key: 'support',
        label: 'Support',
        href: '/admin/support' as Route,
        icon: LifeBuoy
      },
      { key: 'users', label: 'Users', href: '/admin/users', icon: Users },
      {
        key: 'plans',
        label: 'Plans and billing',
        href: '/admin/plans',
        icon: CreditCard
      }
    ]
  },
  {
    label: 'Content',
    items: [
      {
        key: 'inbox',
        label: 'Competitor inbox',
        href: '/admin/inbox',
        icon: Inbox
      },
      {
        key: 'email-library',
        label: 'Email library',
        href: '/admin/templates?view=email-library',
        icon: Mail
      },
      {
        key: 'design-packs',
        label: 'Design packs',
        href: '/admin/design-packs',
        icon: Palette
      },
      {
        key: 'flow-templates',
        label: 'Flow templates',
        href: '/admin/flow-templates',
        icon: Workflow
      },
      {
        key: 'templates',
        label: 'Email blocks',
        href: '/admin/templates',
        icon: LayoutTemplate
      },
      {
        key: 'popups',
        label: 'Popups',
        href: '/admin/popups',
        icon: PanelTop
      },
      {
        key: 'sequences',
        label: 'Sequence cards',
        href: '/admin/sequences',
        icon: GalleryHorizontalEnd
      },
      {
        key: 'autopilot',
        label: 'Autopilot',
        href: '/admin/autopilot',
        icon: Bot
      },
      {
        key: 'gros-emails',
        label: 'Emails from GROS',
        href: '/admin/gros-emails' as Route,
        icon: MailCheck
      },
      {
        key: 'prompts',
        label: 'Prompt library',
        href: '/admin/prompts',
        icon: MessageSquareCode
      }
    ]
  },
  {
    label: 'System',
    items: [
      {
        key: 'operations',
        label: 'Operations',
        href: '/admin/operations',
        icon: Wrench
      },
      {
        key: 'ai',
        label: 'AI cost',
        href: '/admin/ai',
        icon: Coins
      },
      {
        key: 'klaviyo',
        label: 'Klaviyo health',
        href: '/admin/klaviyo',
        icon: PlugZap
      },
      {
        key: 'log',
        label: 'Admin log',
        href: '/admin/log',
        icon: ScrollText
      },
      {
        key: 'team',
        label: 'Admin team',
        href: '/admin/team',
        icon: ShieldCheck
      }
    ]
  }
] as const satisfies readonly AdminNavGroup[]

/** Every sidebar item, in order. */
export const adminNavItems = adminNavGroups.flatMap(
  (g): readonly AdminNavItem[] => g.items
)
export type AdminNavKey =
  (typeof adminNavGroups)[number]['items'][number]['key']
/** Where Open workspace goes: the member's Home. */
export const workspaceHref: Route = '/home'

/** ADM-MENU-001: low rows, so the whole menu fits a laptop window. */
const itemClass =
  'type-caption flex h-9 items-center gap-[var(--space-3)] rounded-[var(--radius-md)] px-[var(--space-3)] lg:h-7'
const quietItem =
  'text-[var(--ink-soft)] hover:bg-[var(--mist)] hover:text-[var(--ink)]'
const groupId = (label: string) => `admin-nav-${label.toLowerCase()}`
const findable = adminNavItems.map(({ key, label, href }) => ({
  key,
  label,
  href
}))

export function AdminSidebar({
  current,
  member = false
}: {
  current?: AdminNavKey
  /** The admin is also a member of a workspace: show Open workspace. */
  member?: boolean
}) {
  return (
    <aside className="flex w-full flex-col gap-[var(--space-2)] bg-[var(--white)] p-[var(--space-3)] lg:sticky lg:top-0 lg:h-dvh lg:w-[240px] lg:shrink-0">
      <div className="flex items-center gap-[var(--space-2)] px-[var(--space-2)]">
        <Mark size={36} decorative />
        <p className="type-body-strong">GROS admin</p>
      </div>
      <AdminFind pages={findable}>
        <nav aria-label="Admin" className="flex flex-col gap-[var(--space-2)]">
          {adminNavGroups.map((group) => (
            <div key={group.label}>
              {group.label ? (
                <p
                  id={groupId(group.label)}
                  className="type-caption px-[var(--space-3)] text-[var(--stone)]"
                >
                  {group.label}
                </p>
              ) : null}
              <ul
                aria-labelledby={group.label ? groupId(group.label) : undefined}
                className="flex flex-col"
              >
                {group.items.map((item) => {
                  const here = item.key === current
                  const Icon = item.icon
                  return (
                    <li key={item.key}>
                      <Link
                        href={item.href}
                        aria-current={here ? 'page' : undefined}
                        className={cn(
                          itemClass,
                          here
                            ? 'bg-[var(--lime)] text-[var(--forest)]'
                            : quietItem
                        )}
                      >
                        <Icon aria-hidden size={16} strokeWidth={2} />
                        {item.label}
                        {item.key === 'support' ||
                        item.key === 'new-clients' ? (
                          <AdminNavCount area={item.key} />
                        ) : null}
                      </Link>
                    </li>
                  )
                })}
              </ul>
            </div>
          ))}
        </nav>
      </AdminFind>
      <div className="flex items-center justify-between">
        {member ? (
          <Link href={workspaceHref} className={cn(itemClass, quietItem)}>
            <LayoutGrid aria-hidden size={16} strokeWidth={2} />
            Open workspace
          </Link>
        ) : null}
        <form action={signOut}>
          <button
            type="submit"
            className={cn(itemClass, quietItem, 'cursor-pointer')}
          >
            <LogOut aria-hidden size={16} strokeWidth={2} />
            Log out
          </button>
        </form>
      </div>
    </aside>
  )
}

/** The admin frame: the sidebar and the page's cards. */
function AdminFrame({
  current,
  title,
  member,
  hideHeading = true,
  children
}: {
  current?: AdminNavKey
  title: string
  member?: boolean
  /** Show unique content titles; navigation already names overview pages. */
  hideHeading?: boolean
  children: ReactNode
}) {
  return (
    <div className={grosRoot('flex min-h-dvh flex-col lg:flex-row')}>
      <a
        href="#main-content"
        className="type-body-strong sr-only rounded-[var(--radius-pill)] bg-[var(--forest)] px-[var(--space-6)] py-[var(--space-3)] text-[var(--white)] focus:not-sr-only focus:absolute focus:top-[var(--space-4)] focus:left-[var(--space-4)] focus:z-10"
      >
        Skip to content
      </a>
      <AdminSidebar current={current} member={member} />
      <div
        className={cn(
          'min-w-0 flex-1 px-[var(--space-8)] pb-[var(--space-12)]',
          hideHeading && 'pt-[var(--space-8)]'
        )}
      >
        <div className="mx-auto w-full max-w-[var(--page-max)]">
          <header className={hideHeading ? 'sr-only' : 'py-[var(--space-8)]'}>
            <h1 className="type-page-title break-words">{title}</h1>
          </header>
          {children}
        </div>
      </div>
    </div>
  )
}

/** An admin page: the sidebar beside its content. */
export function AdminPage({
  current,
  title,
  member,
  hideHeading = true,
  children
}: {
  current?: AdminNavKey
  title: string
  member?: boolean
  /** Show unique content titles; navigation already names overview pages. */
  hideHeading?: boolean
  children: ReactNode
}) {
  return (
    <AdminFrame
      current={current}
      title={title}
      member={member}
      hideHeading={hideHeading}
    >
      <main
        id="main-content"
        tabIndex={-1}
        className="flex flex-col gap-[var(--space-5)] outline-none"
      >
        {children}
      </main>
    </AdminFrame>
  )
}

/**
 * An admin page while its data is read (a route's `loading.tsx`): the
 * sidebar at once and the GROS pending illustration. No `<main>`: the page
 * alone holds the one `main#main-content`.
 */
export function AdminLoadingPage({
  current,
  title,
  words
}: {
  current?: AdminNavKey
  title: string
  words: string
}) {
  return (
    <AdminFrame current={current} title={title}>
      <LoadingSignal words={words} />
    </AdminFrame>
  )
}
