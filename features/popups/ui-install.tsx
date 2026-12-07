'use client'

import type { Route } from 'next'
import { useState } from 'react'
import { Button, ButtonLink } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import type { InstallCheck } from './actions'
import type { PopupEditorView } from './page-model'

/**
 * POP-001, step 3 "Go live": the one line of code to paste into the store
 * theme, with Copy, three plain instructions and Check my site; then the
 * Results card.
 */

const when = (iso: string) =>
  new Date(iso).toLocaleString('en-GB', {
    dateStyle: 'medium',
    timeStyle: 'short'
  })

export function InstallCard({
  view,
  pending,
  install,
  onCheck
}: {
  view: PopupEditorView
  pending: boolean
  install: InstallCheck | null
  onCheck: () => void
}) {
  const { popup } = view
  const code = `<script async src="${view.embedSrc}" data-gros-popup="${popup.publicId}"></script>`
  const [copied, setCopied] = useState<string>('')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setCopied('Copied. Paste it into your theme.')
    } catch {
      setCopied('Could not copy. Select the code and copy it yourself.')
    }
  }
  const seen = popup.installedSeenAt
    ? `Live: seen on ${popup.installedOrigin ?? 'your website'} since ${new Date(popup.installedSeenAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })}.`
    : popup.status === 'published'
      ? 'Published, not installed yet: your website has not loaded it.'
      : 'Not on your website yet. Publish it, then install the code.'
  return (
    <Card>
      <div className="flex flex-col gap-[var(--space-5)]" id="install">
        <div className="flex flex-col gap-[var(--space-1)]">
          <h2 className="type-heading">Install on your website</h2>
          <p className="type-body text-[var(--stone)]">
            Publishing alone shows nothing. Add this line to your website once;
            it holds no private key.
          </p>
        </div>
        <div className="flex flex-col gap-[var(--space-3)]">
          <pre
            className="overflow-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)] text-[13px] leading-[1.5]"
            aria-label="Install code"
          >
            {code}
          </pre>
          <div className="flex flex-wrap items-center gap-[var(--space-3)]">
            <Button
              kind="outline"
              size="row"
              label="Copy the code"
              onClick={copy}
            />
            <p className="type-caption text-[var(--stone)]" role="status">
              {copied}
            </p>
          </div>
        </div>
        <ol className="type-body flex list-decimal flex-col gap-[var(--space-1)] pl-[var(--space-6)]">
          <li>
            Shopify: Online Store → Themes → Edit code → open{' '}
            <span className="font-mono text-[15px]">theme.liquid</span>.
          </li>
          <li>
            Paste the line just before{' '}
            <span className="font-mono text-[15px]">&lt;/body&gt;</span> and
            save.
          </li>
          <li>
            Open your website in a new tab, wait for the popup, then click Check
            my site.
          </li>
        </ol>
        <div className="flex flex-col gap-[var(--space-3)]">
          <p className="type-body">{seen}</p>
          <div className="flex flex-wrap items-center gap-[var(--space-3)]">
            <Button
              kind="outline"
              size="row"
              label="Check my site"
              aria-describedby="install-check"
              disabled={pending}
              onClick={onCheck}
            />
            <p
              id="install-check"
              role="status"
              className={
                install?.error
                  ? 'type-body text-[var(--signal-ink)]'
                  : 'type-body'
              }
            >
              {install === null
                ? ''
                : install.error
                  ? install.error
                  : install.seen
                    ? `Seen on ${install.origin ?? 'your website'} at ${install.at ? when(install.at) : 'an unknown time'}.`
                    : 'Not seen yet. Open your website in a new tab, wait for the popup, then click again.'}
            </p>
          </div>
        </div>
      </div>
    </Card>
  )
}

export function ResultsCard({ view }: { view: PopupEditorView }) {
  const has = view.stats && (view.stats.views || view.stats.submissions)
  return (
    <Card>
      <div className="flex flex-col gap-[var(--space-4)]">
        <h2 className="type-heading">Results</h2>
        {has ? (
          <div className="flex flex-col gap-[var(--space-2)]">
            <p className="type-body">{view.counts}</p>
            <p className="type-caption text-[var(--stone)]">
              Counted from your website: one view per visitor a day, one sign-up
              per email address. {view.stats!.held} kept in GROS,{' '}
              {view.stats!.requested} sent to Klaviyo
              {view.stats!.failed ? `, ${view.stats!.failed} failed` : ''}.
            </p>
            {view.answers.length > 0 ? (
              <dl className="mt-[var(--space-3)] flex flex-col gap-[var(--space-3)]">
                {view.answers.map((a) => (
                  <div key={a.question}>
                    <dt className="type-body-strong">{a.question}</dt>
                    {a.answers.map((x) => (
                      <dd key={x.answer} className="type-body">
                        {x.answer}: {x.count}
                      </dd>
                    ))}
                  </div>
                ))}
              </dl>
            ) : null}
          </div>
        ) : (
          <p className="type-body text-[var(--stone)]">
            No visits yet. Counts start once your website shows the published
            popup.
          </p>
        )}
        <div>
          <ButtonLink
            href={'/popups' as Route}
            label="Back to Popups"
            kind="quiet"
          />
        </div>
      </div>
    </Card>
  )
}
