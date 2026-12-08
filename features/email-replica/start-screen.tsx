'use client'
import { useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Route } from 'next'
import { AppPage } from '@/components/gros/nav'
import { NavigationLink } from '@/components/gros/navigation-link'
import { askAssistant } from '@/features/gros/agent-action'
import { replicaQuestion } from './question'

export function ReferenceReplicaScreen({
  reference,
  owner
}: {
  reference: { id: string; subject: string; html: string } | null
  owner: boolean
}) {
  const router = useRouter()
  const [brief, setBrief] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const request = useRef<string | null>(null)
  return (
    <AppPage current="inspiration" title="Use this design">
      <div className="mx-auto max-w-6xl space-y-6">
        <NavigationLink
          href={'/inspiration' as Route}
          className="text-sm underline"
        >
          Back to Competitors
        </NavigationLink>
        {!reference ? (
          <div role="alert" className="space-y-3">
            <h2 className="text-lg font-semibold">This email is gone</h2>
            <p>
              This reference is unavailable or its brand is no longer followed.
              Choose another email from Competitors.
            </p>
          </div>
        ) : (
          <div className="grid items-start gap-8 lg:grid-cols-2">
            <section
              className="min-w-0 space-y-3"
              aria-label="Chosen reference"
            >
              <h2 className="text-lg font-semibold">{reference.subject}</h2>
              <div className="overflow-auto bg-[var(--mist)] p-2">
                <iframe
                  title="Reference email"
                  srcDoc={reference.html}
                  sandbox=""
                  referrerPolicy="no-referrer"
                  style={{
                    width: 600,
                    height: 760,
                    border: 0,
                    background: 'white'
                  }}
                />
              </div>
            </section>
            <form
              className="space-y-5"
              onSubmit={async (event) => {
                event.preventDefault()
                if (busy || !owner) return
                setBusy(true)
                setError('')
                request.current ??= crypto.randomUUID()
                try {
                  const result = await askAssistant({
                    chat: null,
                    campaign: null,
                    request: request.current,
                    question: replicaQuestion(reference.id, brief)
                  })
                  if ('error' in result) setError(result.error)
                  else router.push(`/gros?chat=${result.chat}` as Route)
                } catch {
                  setError(
                    'The request could not be saved. Your brief is still here; try again.'
                  )
                } finally {
                  setBusy(false)
                }
              }}
            >
              <h2 className="text-2xl font-semibold">
                This design. Your brand.
              </h2>
              <p className="leading-7">
                Keep the composition, spacing and section order. Rebuild it with
                your colours, fonts, products and voice.
              </p>
              <label className="block space-y-2">
                <span className="text-sm font-medium">
                  What should this email promote?{' '}
                  <span className="font-normal">(optional)</span>
                </span>
                <textarea
                  value={brief}
                  onChange={(e) => {
                    setBrief(e.target.value)
                    request.current = null
                  }}
                  maxLength={2000}
                  disabled={busy}
                  className="min-h-32 w-full rounded-lg border border-[var(--stone)] bg-white p-3 text-base"
                  placeholder="A product, launch or approved offer"
                />
              </label>
              <button
                type="submit"
                disabled={busy || !owner}
                className="rounded-lg bg-[var(--forest)] px-5 py-3 text-sm font-semibold text-white disabled:opacity-60"
              >
                {busy ? 'Opening your build…' : 'Replicate for my brand'}
              </button>
              {!owner ? (
                <p>Only the workspace owner can start this build.</p>
              ) : null}
              <p role="alert" className="text-sm text-[var(--signal-ink)]">
                {error}
              </p>
            </form>
          </div>
        )}
      </div>
    </AppPage>
  )
}
