'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ChevronDown, ExternalLink, Search, Star, X } from 'lucide-react'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { DesignFinder } from '@/features/campaign-workspace/design-finder'
import { isSuppressionCandidate } from './cleanup'
import type { StoredInsights } from './stored'
import { count, type SegmentIdea } from './insights'
import { audienceCampaignHref } from './campaign-intent'
import styles from './segments-workspace.module.css'

type View = 'campaigns' | 'cleanup' | 'saved'
type Selection = {
  key: string
  name: string
  people: number | null
  rule: string | null
  query: string
}
type Review = {
  name: string
  people: number | null
  rule: string | null
  saved: boolean
}

const suggestions: Record<string, { label: string; query: string }> = {
  due_second: {
    label: 'Try a bestseller or a reason to come back',
    query: 'bestsellers'
  },
  third_order: {
    label: 'Introduce their next favourite',
    query: 'bestsellers'
  },
  overdue: {
    label: 'Bring them back with a personal note',
    query: 'founder note'
  },
  vip_quiet: {
    label: 'Give them a personal invitation',
    query: 'founder note'
  },
  clicked_not_bought: {
    label: 'Build trust with reviews and bestsellers',
    query: 'reviews bestsellers'
  },
  full_price: {
    label: 'Share new arrivals without a discount',
    query: 'new arrivals'
  },
  next_product: {
    label: 'Show them what pairs with their purchase',
    query: 'bestsellers'
  }
}
const ideaSelection = (idea: SegmentIdea): Selection => ({
  key: `idea:${idea.key}`,
  name: idea.name,
  people: idea.people,
  rule: idea.rule,
  query: suggestions[idea.key]?.query ?? 'bestsellers'
})

export function SegmentsWorkspace({
  insights,
  source,
  sample,
  owner,
  initialView = 'campaigns'
}: {
  insights: StoredInsights
  source: string
  sample: boolean
  owner: boolean
  initialView?: View
}) {
  const router = useRouter()
  const [view, setView] = useState<View>(initialView)
  const [query, setQuery] = useState('')
  const [expanded, setExpanded] = useState<string | null>(null)
  const [finding, setFinding] = useState<Selection | null>(null)
  const [review, setReview] = useState<Review | null>(null)
  const finder = useRef<HTMLDialogElement>(null)
  const cleanup = useRef<HTMLDialogElement>(null)
  const origin = useRef<HTMLElement | null>(null)
  const full = 'empty' in insights ? null : insights
  const matches = (name: string) =>
    name.toLowerCase().includes(query.trim().toLowerCase())
  const ideas = (full?.tryIdeas ?? []).filter((i) => matches(i.name))
  const candidates = (full?.suppressIdeas ?? []).filter(
    (i) => isSuppressionCandidate(i) && matches(i.name)
  )
  const skips = (full?.suppressIdeas ?? []).filter(
    (i) => !isSuppressionCandidate(i) && matches(i.name)
  )
  const segments = insights.segments?.filter((s) => matches(s.name))
  const lists = insights.lists?.filter((s) => matches(s.name))

  useEffect(() => {
    const dialog = finding ? finder.current : review ? cleanup.current : null
    if (!dialog) return
    dialog.showModal()
    const before = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      dialog.close()
      document.body.style.overflow = before
    }
  }, [finding, review])

  function close() {
    setFinding(null)
    setReview(null)
    origin.current?.focus()
  }
  function find(selection: Selection) {
    origin.current = document.activeElement as HTMLElement
    setFinding(selection)
  }
  function inspect(next: Review) {
    origin.current = document.activeElement as HTMLElement
    setReview(next)
  }
  function switchView(next: View) {
    setView(next)
    setQuery('')
  }
  const noMatches = (
    <div className={styles.empty}>
      <h3>No matching audiences</h3>
      <p>Try a different name.</p>
      <button className={styles.action} onClick={() => setQuery('')}>
        Clear search
      </button>
    </div>
  )

  function campaignActions(selection: Selection, disabled = false) {
    return (
      <div className={styles.actions}>
        <button
          className={styles.action}
          disabled={disabled}
          onClick={() => find(selection)}
          aria-label={`Find campaign for ${selection.name}`}
        >
          Find campaign
        </button>
        {disabled ? (
          <button className={styles.primary} disabled>
            Create campaign
          </button>
        ) : (
          <Link
            href={audienceCampaignHref(selection.key)}
            className={styles.primary}
            aria-label={`Create campaign for ${selection.name}`}
          >
            Create campaign
          </Link>
        )}
      </div>
    )
  }

  return (
    <section className={styles.workspace} aria-label="Segment actions">
      <div className={styles.toolbar}>
        <div className={styles.views} role="group" aria-label="Segment views">
          {(
            [
              ['campaigns', 'Send a campaign'],
              ['cleanup', 'List cleanup'],
              ['saved', 'Saved audiences']
            ] as const
          ).map(([key, title]) => (
            <button
              key={key}
              type="button"
              aria-pressed={view === key}
              onClick={() => switchView(key)}
            >
              {title}
            </button>
          ))}
        </div>
        <label className={styles.search}>
          <Search size={18} aria-hidden />
          <input
            aria-label="Search segments"
            placeholder="Search audiences"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
      </div>
      <div className={styles.notice}>
        <span>{sample ? 'Sample data · No live profiles' : source}</span>
        {sample ? (
          <Link href="/settings#klaviyo">Connect live Klaviyo</Link>
        ) : null}
      </div>

      {view === 'campaigns' ? (
        <section aria-label="Campaign audiences">
          <div className={styles.columns} aria-hidden>
            <span>Audience</span>
            <span>Est. profiles</span>
            <span />
          </div>
          {ideas.length ? (
            <ul className={styles.rows}>
              {ideas.map((idea) => (
                <li key={idea.key} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div>
                      <div className={styles.audienceTitle}>
                        <h3 className={styles.name}>{idea.name}</h3>
                        <button
                          className={styles.disclosure}
                          aria-label={`View rules for ${idea.name}`}
                          aria-expanded={expanded === idea.key}
                          aria-controls={`rules-${idea.key}`}
                          onClick={() =>
                            setExpanded(expanded === idea.key ? null : idea.key)
                          }
                        >
                          <ChevronDown size={16} aria-hidden />
                        </button>
                      </div>
                      <p className={styles.hint}>
                        {suggestions[idea.key]?.label ??
                          'Create a campaign for this audience'}
                      </p>
                    </div>
                    <div className={styles.count}>
                      {count(idea.people)}
                      <small>estimated</small>
                    </div>
                    {campaignActions(ideaSelection(idea))}
                  </div>
                  {expanded === idea.key ? (
                    <div
                      className={styles.details}
                      id={`rules-${idea.key}`}
                      role="region"
                      aria-label={`Rules for ${idea.name}`}
                    >
                      <p>
                        <strong>{idea.rule}</strong>
                      </p>
                      <p>{idea.why}</p>
                      <p>
                        Audience idea · Confirm a matching Klaviyo segment
                        before sending.
                      </p>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : query ? (
            noMatches
          ) : (
            <div className={styles.empty}>
              <h3>No campaign suggestions yet</h3>
              <p>Use one of your saved Klaviyo segments to start.</p>
              <button
                className={styles.action}
                onClick={() => switchView('saved')}
              >
                View saved audiences
              </button>
            </div>
          )}
        </section>
      ) : view === 'cleanup' ? (
        <>
          <div className={styles.cleanupIntro}>
            <div>
              <h2>Review inactive profiles</h2>
              <p>
                Review inactive profiles for suppression to reduce your billable
                Klaviyo audience.
              </p>
            </div>
            <aside>
              <strong>Suppression stops all marketing email</strong>
              <p>
                Profiles and order history stay. Your bill may fall if the
                reduced active count qualifies for a lower plan.
              </p>
            </aside>
          </div>
          <h3 className={styles.sectionHeading}>Review for suppression</h3>
          {candidates.length ? (
            <ul className={styles.rows}>
              {candidates.map((idea) => (
                <li key={idea.key} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div>
                      <h4 className={styles.name}>{idea.name}</h4>
                      <p className={styles.hint}>
                        {idea.key.startsWith('segment_')
                          ? 'Check its rules and recent activity before suppressing'
                          : 'No repeat purchase for over a year · Review engagement first'}
                      </p>
                    </div>
                    <div className={styles.count}>
                      {count(idea.people)}
                      <small>to review</small>
                    </div>
                    <div className={styles.actions}>
                      <button
                        className={styles.action}
                        onClick={() =>
                          inspect({
                            name: idea.name,
                            people: idea.people,
                            rule: idea.key.startsWith('segment_')
                              ? null
                              : idea.rule,
                            saved: idea.key.startsWith('segment_')
                          })
                        }
                      >
                        Review suppression
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          ) : query ? (
            noMatches
          ) : (
            <p className={styles.hint}>
              No inactive audiences to review right now.
            </p>
          )}
          <h3 className={styles.sectionHeading}>
            Consider skipping in promotions
          </h3>
          <p className={styles.hint}>
            Campaign exclusions only. These profiles remain active and billable.
          </p>
          <ul className={styles.rows}>
            {skips.map((idea) => (
              <li key={idea.key} className={styles.skipRow}>
                <div>
                  <h4 className={styles.name}>{idea.name}</h4>
                  <details className={styles.details}>
                    <summary>
                      View rules <ChevronDown size={14} aria-hidden />
                    </summary>
                    <p>{idea.rule}</p>
                    <p>{idea.why}</p>
                  </details>
                </div>
                <div className={styles.count}>
                  {count(idea.people)}
                  <small>estimated profiles</small>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : (
        <>
          <h2 className={styles.sectionHeading}>Your Klaviyo segments</h2>
          {!segments ? (
            <p role="status" className={styles.hint}>
              Segments could not be read. Try again later.
            </p>
          ) : segments.length ? (
            <ul className={styles.rows}>
              {segments.map((segment) => (
                <li key={segment.id} className={styles.row}>
                  <div className={styles.rowMain}>
                    <div>
                      <h3 className={styles.name}>
                        {segment.name}
                        {segment.starred ? (
                          <Star
                            size={14}
                            role="img"
                            aria-label="Starred in Klaviyo"
                            className={styles.star}
                          />
                        ) : null}
                      </h3>
                      <p className={styles.hint}>
                        {segment.active
                          ? 'Saved in Klaviyo'
                          : 'Inactive in Klaviyo · Review before use'}
                      </p>
                    </div>
                    <div className={styles.count}>
                      {segment.people === null ? '—' : count(segment.people)}
                      <small>profiles at last sync</small>
                    </div>
                    {campaignActions(
                      {
                        key: `segment:${segment.id}`,
                        name: segment.name,
                        people: segment.people,
                        rule: null,
                        query: 'bestsellers'
                      },
                      !segment.active || segment.people === 0
                    )}
                  </div>
                </li>
              ))}
            </ul>
          ) : query ? (
            noMatches
          ) : (
            <p className={styles.hint}>No segments in Klaviyo yet.</p>
          )}
          <h2 className={styles.sectionHeading}>Your Klaviyo lists</h2>
          {!lists ? (
            <p className={styles.hint}>
              Lists could not be read. Try again later.
            </p>
          ) : lists.length ? (
            <ul className={styles.rows}>
              {lists.map((list) => (
                <li key={list.id} className={styles.skipRow}>
                  <h3 className={styles.name}>{list.name}</h3>
                  <span className={styles.hint}>
                    {list.people === null
                      ? 'Size unavailable'
                      : `${count(list.people)} profiles`}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.hint}>
              {query ? 'No matching lists.' : 'No lists in Klaviyo yet.'}
            </p>
          )}
        </>
      )}

      <dialog
        ref={finder}
        className={styles.dialog}
        aria-labelledby="segment-finder-title"
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
      >
        {finding ? (
          <>
            <header className={styles.dialogHeader}>
              <div>
                <h2 id="segment-finder-title">Find a campaign</h2>
                <p>
                  For {finding.name}
                  {finding.people === null
                    ? ''
                    : ` · ${count(finding.people)} ${finding.key.startsWith('idea:') ? 'estimated ' : ''}profiles`}
                </p>
              </div>
              <button
                className={styles.close}
                onClick={close}
                aria-label="Close campaign finder"
              >
                <X size={20} />
              </button>
            </header>
            <div className={styles.dialogBody}>
              <DesignFinder
                key={finding.key}
                initialQuery={finding.query}
                choose={(design) => {
                  router.push(audienceCampaignHref(finding.key, design.id))
                  close()
                }}
              />
            </div>
          </>
        ) : null}
      </dialog>
      <dialog
        ref={cleanup}
        className={`${styles.dialog} ${styles.reviewDialog}`}
        aria-labelledby="suppression-review-title"
        onCancel={(e) => {
          e.preventDefault()
          close()
        }}
      >
        {review ? (
          <>
            <header className={styles.dialogHeader}>
              <div>
                <h2 id="suppression-review-title">Review suppression</h2>
                <p>Final review and confirmation happen in Klaviyo</p>
              </div>
              <button
                className={styles.close}
                onClick={close}
                aria-label="Close suppression review"
              >
                <X size={20} />
              </button>
            </header>
            <div className={`${styles.dialogBody} ${styles.reviewBody}`}>
              <dl className={styles.reviewFacts}>
                <dt>Audience</dt>
                <dd>{review.name}</dd>
                <dt>Profiles to review</dt>
                <dd>
                  {review.people === null
                    ? 'Check in Klaviyo'
                    : `${count(review.people)}${review.saved ? ' at last sync' : ' estimated'}`}
                </dd>
                <dt>Expected saving</dt>
                <dd>Depends on active profiles and plan</dd>
              </dl>
              {sample ? (
                <p role="status">
                  <strong>This is sample data.</strong> Connect live Klaviyo to
                  review your own profiles.
                </p>
              ) : !owner ? (
                <p role="status">
                  Ask your workspace owner to review suppression in Klaviyo.
                </p>
              ) : (
                <>
                  {!review.saved ? (
                    <p>
                      This is an audience idea. Create and verify a segment in
                      Klaviyo first: <strong>{review.rule}</strong>.
                    </p>
                  ) : (
                    <p>
                      Review the rules for <strong>{review.name}</strong> in
                      Klaviyo. Its name alone does not confirm that everyone is
                      inactive.
                    </p>
                  )}
                  <ol>
                    <li>
                      In <strong>Audience → Lists & segments</strong>, find and
                      verify this audience.
                    </li>
                    <li>
                      Open its menu → <strong>Suppress current members</strong>.
                    </li>
                    <li>
                      Choose <strong>Suppress inactive profiles</strong> when
                      available. If it is unavailable, check every rule before
                      suppressing the whole group.
                    </li>
                  </ol>
                  <p>
                    Suppression stops marketing email across campaigns and
                    flows. It keeps profiles and order history. It applies to
                    current members, not future additions.
                  </p>
                </>
              )}
            </div>
            <footer className={styles.dialogFooter}>
              <a
                href="https://help.klaviyo.com/hc/en-us/articles/24312135764251"
                target="_blank"
                rel="noopener noreferrer"
              >
                Klaviyo suppression guide
              </a>
              {sample ? (
                <Link href="/settings#klaviyo" className={styles.primary}>
                  Connect Klaviyo
                </Link>
              ) : owner ? (
                <a
                  className={styles.external}
                  href="https://www.klaviyo.com/lists"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Continue in Klaviyo <ExternalLink size={15} aria-hidden />
                </a>
              ) : (
                <button className={styles.action} onClick={close}>
                  Close
                </button>
              )}
            </footer>
          </>
        ) : null}
      </dialog>
    </section>
  )
}
