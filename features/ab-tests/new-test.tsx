'use client'

import type { Route } from 'next'
import { useState } from 'react'
import { ActionButton } from '@/components/gros/action'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import { NavigationLink as Link } from '@/components/gros/navigation-link'
import { makeFlowTest } from './actions'
import styles from './tests.module.css'

export type NewTestFlow = {
  id: string
  name: string
  offers: { code: string; label: string }[]
  offerNow: string | null
  noOffer: string | null
  first: { subject: string; preview: string } | null
}

/** ABT-001: which flow, what version B has instead, and it is made. */
export function NewTest({
  flows,
  closed,
  asked
}: {
  flows: NewTestFlow[]
  closed: { id: string; name: string; why: string; test?: string }[]
  asked?: string
}) {
  const [id, setId] = useState(
    flows.find((f) => f.id === asked)?.id ?? flows[0]?.id
  )
  const flow = flows.find((f) => f.id === id)
  const [picked, setKind] = useState<'offer' | 'subject'>('offer')
  // The other kind when this flow cannot have the picked one.
  const kind = !flow?.offers.length ? 'subject' : flow.first ? picked : 'offer'
  return (
    <Card size="small">
      <div className={styles.form}>
        <fieldset className={styles.choices}>
          <legend className="gros-field-label mb-[var(--space-2)]">Flow</legend>
          {flows.map((f) => (
            <label key={f.id} className={styles.choice}>
              <input
                type="radio"
                name="pick-flow"
                checked={f.id === id}
                onChange={() => setId(f.id)}
              />
              <span className="type-body-strong">{f.name}</span>
            </label>
          ))}
          {closed.map((f) => (
            <label key={f.id} className={styles.choice}>
              <input type="radio" name="pick-flow" disabled />
              <span className="type-body flex-1">{f.name}</span>
              {f.test ? (
                <Link
                  href={`/tests/${f.test}` as Route}
                  className="type-caption underline"
                >
                  Open its test
                </Link>
              ) : (
                <span className="type-caption">{f.why}</span>
              )}
            </label>
          ))}
          {!flows.length && !closed.length ? (
            <p className="type-body text-[var(--stone)]">
              Build a flow first.{' '}
              <Link href="/journey" className="underline">
                Open Flows
              </Link>
            </p>
          ) : null}
        </fieldset>
        {flow ? (
          <div>
            <fieldset className={styles.choices}>
              <legend className="gros-field-label mb-[var(--space-2)]">
                What to test
              </legend>
              <label className={styles.choice}>
                <input
                  type="radio"
                  name="pick-kind"
                  checked={kind === 'offer'}
                  disabled={!flow.offers.length}
                  onChange={() => setKind('offer')}
                />
                <span className="type-body-strong">Offer</span>
                {flow.noOffer ? (
                  <span className="type-caption">{flow.noOffer}</span>
                ) : null}
              </label>
              <label className={styles.choice}>
                <input
                  type="radio"
                  name="pick-kind"
                  checked={kind === 'subject'}
                  disabled={!flow.first}
                  onChange={() => setKind('subject')}
                />
                <span className="type-body-strong">
                  Subject of the first email
                </span>
              </label>
            </fieldset>
            <ActionButton
              key={`${flow.id}:${kind}`}
              action={makeFlowTest}
              label="Make the test"
              fields={{ flow: flow.id, kind }}
            >
              <p>
                <span className="gros-field-label block">Version A</span>
                <span className="type-body">
                  {kind === 'offer' ? flow.offerNow : flow.first?.subject}
                </span>
              </p>
              {kind === 'offer' ? (
                <fieldset className={styles.choices}>
                  <legend className="gros-field-label mb-[var(--space-2)]">
                    Version B
                  </legend>
                  {flow.offers.map((o, i) => (
                    <label key={o.code} className={styles.choice}>
                      <input
                        type="radio"
                        name="code"
                        value={o.code}
                        defaultChecked={!i}
                      />
                      <span className="type-body">{o.label}</span>
                    </label>
                  ))}
                </fieldset>
              ) : (
                <>
                  <Field
                    label="Version B subject"
                    name="subject"
                    required
                    minLength={3}
                    maxLength={150}
                    autoComplete="off"
                  />
                  <Field
                    label="Version B preview text"
                    name="preview"
                    maxLength={150}
                    defaultValue={flow.first?.preview}
                    autoComplete="off"
                  />
                </>
              )}
            </ActionButton>
          </div>
        ) : null}
      </div>
    </Card>
  )
}
