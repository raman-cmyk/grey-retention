'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import type { Route } from 'next'
import { Copy, Search, X } from 'lucide-react'
import { Button, ButtonLink } from '@/components/gros/button'
import { NavigationLink } from '@/components/gros/navigation-link'
import type { StoreRow } from './data'
import { klaviyoWords, onboardingWords } from './store-labels'
import { StoreSettingsForm } from './store-settings-form'
import { AdminTable, ClosedForm, Two, day } from './ui'
import styles from './store-directory.module.css'

const pageSize = 25
const issueFilters = [
  ['all', 'All stores'],
  ['setup', 'Setup incomplete'],
  ['klaviyo', 'Klaviyo key missing'],
  ['invited', 'Owner invite pending'],
  ['owner', 'No owner or invite']
] as const
const sections = [
  ['billing', 'Usage & billing'],
  ['connections', 'Connections'],
  ['people', 'People & support'],
  ['activity', 'Activity & notes']
] as const
type Issue = (typeof issueFilters)[number][0]
type StateFilter = 'all' | StoreRow['status']
type Sort = 'recent' | 'name' | 'newest'

const storeHref = (id: string) => `/admin/clients/${id}` as Route

function matchesIssue(store: StoreRow, issue: Issue) {
  switch (issue) {
    case 'setup':
      return store.onboarding !== 'complete'
    case 'klaviyo':
      return store.klaviyo !== 'active'
    case 'invited':
      return !store.owner && Boolean(store.ownerInvite)
    case 'owner':
      return !store.owner && !store.ownerInvite
    case 'all':
      return true
  }
}

function dateValue(iso: string | null) {
  return iso ? Date.parse(iso) || 0 : 0
}

export function StoreDirectory({
  stores,
  children
}: {
  stores: StoreRow[]
  children?: ReactNode
}) {
  const [search, setSearch] = useState('')
  const [state, setState] = useState<StateFilter>('all')
  const [issue, setIssue] = useState<Issue>('all')
  const [sort, setSort] = useState<Sort>('recent')
  const [page, setPage] = useState(0)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const selected = stores.find((store) => store.id === selectedId)
  const query = search.trim().toLowerCase()
  const filtering = Boolean(search || state !== 'all' || issue !== 'all')
  const matches = stores
    .filter(
      (store) =>
        (state === 'all' || store.status === state) &&
        matchesIssue(store, issue) &&
        (!query ||
          [
            store.name,
            store.slug,
            store.owner,
            store.ownerInvite,
            store.id
          ].some((value) => value?.toLowerCase().includes(query)))
    )
    .sort((a, b) => {
      const byName = a.name.localeCompare(b.name) || a.id.localeCompare(b.id)
      if (sort === 'name') return byName
      const sortField = sort === 'newest' ? 'createdAt' : 'lastActivity'
      return dateValue(b[sortField]) - dateValue(a[sortField]) || byName
    })
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1)
  const currentPage = Math.min(page, lastPage)
  const first = currentPage * pageSize
  const visible = matches.slice(first, first + pageSize)

  return (
    <>
      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <label className={styles.search}>
            <Search size={17} aria-hidden="true" />
            <span className="sr-only">Search stores</span>
            <input
              type="search"
              placeholder="Search stores or owners"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value)
                setPage(0)
              }}
            />
          </label>
          <select
            aria-label="Store status"
            value={state}
            onChange={(event) => {
              setState(event.target.value as StateFilter)
              setPage(0)
            }}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="paused">Paused</option>
          </select>
          <select
            aria-label="Store issues"
            value={issue}
            onChange={(event) => {
              setIssue(event.target.value as Issue)
              setPage(0)
            }}
          >
            {issueFilters.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
          <select
            aria-label="Sort stores"
            value={sort}
            onChange={(event) => {
              setSort(event.target.value as Sort)
              setPage(0)
            }}
          >
            <option value="recent">Recent activity</option>
            <option value="name">Store name A–Z</option>
            <option value="newest">Newest stores</option>
          </select>
          {filtering ? (
            <button
              type="button"
              className={styles.textButton}
              onClick={() => {
                setSearch('')
                setState('all')
                setIssue('all')
                setPage(0)
              }}
            >
              Clear filters
            </button>
          ) : null}
        </div>
        {children}
      </div>
      <AdminTable
        label="Stores"
        empty={filtering ? 'No stores match your filters.' : 'No stores yet.'}
        columns={[
          { label: 'Store', width: 'minmax(0,2fr)' },
          { label: 'Owner', width: 'minmax(0,2fr)' },
          { label: 'People' },
          { label: 'Klaviyo' },
          { label: 'State' },
          { label: 'Last activity' },
          { label: 'Actions', width: 'minmax(118px,1.2fr)' }
        ]}
        rows={visible.map((store) => ({
          key: store.id,
          cells: [
            <Two
              key="store"
              main={store.name}
              sub={onboardingWords[store.onboarding] ?? store.onboarding}
            />,
            store.owner ??
              (store.ownerInvite
                ? `${store.ownerInvite} (invited)`
                : 'No owner'),
            `${store.members}${store.invites ? ` + ${store.invites} invited` : ''}`,
            klaviyoWords(store.klaviyo),
            store.status === 'active' ? 'Active' : 'Paused',
            day(store.lastActivity),
            <div key="actions" className={styles.actions}>
              <NavigationLink
                href={storeHref(store.id)}
                prefetch={false}
                aria-label={`Open ${store.name}`}
                className={styles.textButton}
              >
                Open
              </NavigationLink>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-label={`Manage ${store.name}`}
                className={styles.manage}
                onClick={() => setSelectedId(store.id)}
              >
                Manage
              </button>
            </div>
          ]
        }))}
      />
      {lastPage > 0 ? (
        <nav aria-label="Store pages" className={styles.pagination}>
          <span aria-live="polite">
            {first + 1}–{first + visible.length} of {matches.length}
          </span>
          <div>
            <Button
              size="row"
              kind="outline"
              label="Previous"
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            />
            <Button
              size="row"
              kind="outline"
              label="Next"
              disabled={currentPage === lastPage}
              onClick={() => setPage(currentPage + 1)}
            />
          </div>
        </nav>
      ) : null}
      {selected ? (
        <StoreManageDialog
          key={selected.id}
          store={selected}
          onClose={() => setSelectedId(null)}
        />
      ) : null}
    </>
  )
}

function StoreManageDialog({
  store,
  onClose
}: {
  store: StoreRow
  onClose: () => void
}) {
  const ref = useRef<HTMLDialogElement>(null)
  const [copyStatus, setCopyStatus] = useState<'copied' | 'failed' | null>(null)

  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (!dialog.open) dialog.showModal()
  }, [])

  async function copyId() {
    try {
      await navigator.clipboard.writeText(store.id)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
  }

  return (
    <dialog
      ref={ref}
      className={styles.dialog}
      aria-labelledby="store-manage-title"
      onClose={onClose}
    >
      <div className={styles.dialogContent}>
        <header className={styles.dialogHeader}>
          <div>
            <h2 id="store-manage-title" className="type-heading">
              {store.name}
            </h2>
            <p className="type-caption text-[var(--stone)]">{store.slug}</p>
          </div>
          <button
            type="button"
            className={styles.iconButton}
            aria-label="Close store controls"
            onClick={() => ref.current?.close()}
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>
        <nav className={styles.shortcuts} aria-label="Store shortcuts">
          {sections.map(([section, label]) => (
            <ButtonLink
              key={section}
              href={`${storeHref(store.id)}?section=${section}` as Route}
              kind="outline"
              size="row"
              label={label}
            />
          ))}
        </nav>
        <ClosedForm label="Edit store">
          <StoreSettingsForm store={store} />
        </ClosedForm>
        <div className={styles.copy}>
          <button type="button" className={styles.textButton} onClick={copyId}>
            <Copy size={15} aria-hidden="true" />
            Copy store ID
          </button>
          <span role="status">
            {copyStatus === 'copied'
              ? 'Copied'
              : copyStatus === 'failed'
                ? store.id
                : ''}
          </span>
        </div>
      </div>
    </dialog>
  )
}
