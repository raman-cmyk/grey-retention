'use client'

import type { Route } from 'next'
import { useActionState, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { trackDomain } from '@/features/competitors/library/inspirations/actions'
import {
  domainShape,
  trackedDomainOf
} from '@/features/competitors/library/inspirations/domain'
import type { LibraryItem } from '@/features/competitors/library/reference-library/model'
import type { InspirationView } from '@/features/competitors/inspiration/read-model'
import { CampaignPreview } from './preview'

type Brand = { name: string; domain: string; followable: boolean }

export function FollowCampaignBrand({
  back,
  view,
  emails
}: {
  back: Route
  view: Pick<
    InspirationView,
    | 'niche'
    | 'suggestions'
    | 'brands'
    | 'followed'
    | 'limit'
    | 'slotsLeft'
    | 'unread'
  >
  emails: LibraryItem[]
}) {
  const [query, setQuery] = useState('')
  const [brand, setBrand] = useState<Brand | null>(null)
  const brands = new Map<string, Brand>(
    view.brands.map((entry) => [
      entry.domain,
      { name: entry.name, domain: entry.domain, followable: true }
    ])
  )
  for (const suggestion of view.suggestions)
    brands.set(suggestion.domain, {
      name: suggestion.name || suggestion.domain,
      domain: suggestion.domain,
      followable: suggestion.followable
    })
  const term = query.trim().toLowerCase()
  const found = [...brands.values()].filter((entry) =>
    `${entry.name} ${entry.domain}`.toLowerCase().includes(term)
  )
  const domain = trackedDomainOf(query)
  const manual =
    !found.some((entry) => entry.domain === domain) && domainShape.test(domain)
      ? { name: domain, domain, followable: true }
      : null
  const close = (
    <Link
      href={back}
      className="campaign-icon-button"
      aria-label="Back to campaigns"
    >
      <X size={22} aria-hidden="true" />
    </Link>
  )
  return (
    <section className="campaign-follow-card" aria-label="Follow a brand">
      {brand ? (
        <BrandPreview
          key={brand.domain}
          brand={brand}
          close={close}
          back={back}
          followed={view.followed.includes(brand.domain)}
          slotsLeft={view.slotsLeft}
          emails={emails
            .filter((email) => email.domain === brand.domain)
            .slice(0, 10)}
          onBack={() => setBrand(null)}
        />
      ) : (
        <>
          <header className="campaign-dialog-header">
            <h2>Follow a brand</h2>
            {close}
          </header>
          <input
            className="campaign-input campaign-follow-search"
            type="search"
            aria-label="Search a brand name or website"
            placeholder="Search a brand name or website"
            value={query}
            maxLength={240}
            onChange={(event) => setQuery(event.target.value)}
          />
          <div className="campaign-follow-label">
            <h3>Brands in your niche</h3>
            {view.niche ? <span>{view.niche}</span> : null}
          </div>
          {view.unread.includes('suggestions') && !found.length ? (
            <p role="status">
              Suggestions are unavailable. You can still look up a brand by
              website.
            </p>
          ) : null}
          <ul className="campaign-follow-list">
            {[...found, ...(manual ? [manual] : [])].map((entry) => (
              <li key={entry.domain}>
                <div>
                  <strong>{entry.name}</strong>
                  <span>{entry.domain}</span>
                </div>
                <button
                  type="button"
                  className="campaign-text-button"
                  aria-label={`Preview ${entry.name}`}
                  onClick={() => setBrand(entry)}
                >
                  Preview
                </button>
              </li>
            ))}
          </ul>
          {!found.length && !manual ? (
            <p>Enter a brand website to continue.</p>
          ) : null}
          <footer className="campaign-follow-label">
            <span>
              {view.limit - view.slotsLeft} of {view.limit} brands followed
            </span>
            <Link href="/inspiration?follow=1" className="campaign-text-button">
              Manage followed brands
            </Link>
          </footer>
        </>
      )}
    </section>
  )
}

function BrandPreview({
  brand,
  close,
  back,
  emails,
  followed,
  slotsLeft,
  onBack
}: {
  brand: Brand
  close: React.ReactNode
  back: Route
  emails: LibraryItem[]
  followed: boolean
  slotsLeft: number
  onBack: () => void
}) {
  const [state, follow, pending] = useActionState(trackDomain, {})
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    heading.current?.focus({ preventScroll: true })
  }, [])
  const [onlyDesigned, setOnlyDesigned] = useState(true)
  const visible = onlyDesigned
    ? emails.filter((email) => email.format === 'design')
    : emails
  const library =
    `/inspiration?source=competitors&brand=${encodeURIComponent(brand.domain)}${onlyDesigned ? '&show=design' : ''}` as Route
  return (
    <>
      <header className="campaign-dialog-header">
        <div>
          <h2 ref={heading} tabIndex={-1}>
            {state.message ? 'Following' : brand.name}
          </h2>
          <p>{brand.domain}</p>
        </div>
        {close}
      </header>
      {state.message ? <p role="status">{state.message}</p> : null}
      {!state.message ? (
        <>
          <div className="campaign-follow-label">
            <h3>Recent emails</h3>
            <label>
              <input
                type="checkbox"
                checked={onlyDesigned}
                onChange={(event) => setOnlyDesigned(event.target.checked)}
              />{' '}
              Only designed emails
            </label>
          </div>
          {visible.length ? (
            <ul className="campaign-follow-emails">
              {visible.map((email) => (
                <li key={email.id}>
                  <CampaignPreview
                    title={email.title}
                    channel={
                      email.format === 'design' ? 'email_design' : 'email_text'
                    }
                    html={email.original?.html ?? email.preview?.html ?? null}
                    text={email.text}
                  />
                  <strong>{email.title}</strong>
                </li>
              ))}
            </ul>
          ) : (
            <p>No recent {onlyDesigned ? 'designed ' : ''}emails to preview.</p>
          )}
          <p>
            New captured emails appear in Competitors, where you can use them as
            campaign references.
          </p>
        </>
      ) : null}
      {state.error ? <p role="alert">{state.error}</p> : null}
      <form action={follow} className="campaign-follow-actions">
        {pending ? null : (
          <button
            className="campaign-text-button"
            type="button"
            onClick={onBack}
          >
            Back
          </button>
        )}
        {state.message || followed ? (
          <>
            <Link href={library} className="campaign-text-button">
              See their emails
            </Link>
            <Link href="/plan/review" className="campaign-text-button">
              Review scheduled campaigns
            </Link>
            <Link href={back} className="campaign-button">
              Back to calendar
            </Link>
          </>
        ) : brand.followable && slotsLeft > 0 ? (
          <>
            <input type="hidden" name="domain" value={brand.domain} />
            <button
              className="campaign-button"
              type="submit"
              disabled={pending}
            >
              {pending ? 'Following…' : 'Follow'}
            </button>
          </>
        ) : (
          <p>
            {slotsLeft <= 0
              ? 'Unfollow a brand before adding another.'
              : 'Following this brand is unavailable.'}
          </p>
        )}
      </form>
    </>
  )
}
