'use client'
import type { Route } from 'next'
import { AppPage } from '@/components/gros/nav'
import { NavigationLink } from '@/components/gros/navigation-link'
import { UseReferenceDesign } from './use-reference'

export function ReferenceReplicaScreen({
  reference,
  owner
}: {
  reference: { id: string; subject: string; html: string } | null
  owner: boolean
}) {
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
            <section className="space-y-5">
              <h2 className="text-2xl font-semibold">Make this design yours</h2>
              <p>
                See your branded design, edit your campaign and choose when to
                send it.
              </p>
              {owner ? (
                <UseReferenceDesign
                  id={reference.id}
                  href={`/inspiration/use?reference=${reference.id}` as Route}
                />
              ) : (
                <p>Only the workspace owner can create this campaign.</p>
              )}
            </section>
          </div>
        )}
      </div>
    </AppPage>
  )
}
