'use client'

import { useActionState, useState } from 'react'
import { Button, buttonClasses } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { useHydrated } from '@/components/ui/use-hydrated'
import { saveBrandFooter } from './actions'
import styles from './footer-form.module.css'

export function FooterForm({
  choices,
  chosen,
  owner,
  from
}: {
  choices: { key: string; name: string; html: string }[]
  chosen: string
  owner: boolean
  from: 'setup' | 'brand'
}) {
  const [state, action, pending] = useActionState(saveBrandFooter, {})
  const hydrated = useHydrated()
  // On Brand the footer in use shows; the choices open when he asks.
  const [open, setOpen] = useState(from === 'setup')
  const current = choices.find((c) => c.key === chosen) ?? choices[0]
  if (!open && current)
    return (
      <div className="flex w-full flex-col items-start gap-[var(--space-4)]">
        <div className={styles.current}>
          <FooterPreview name={current.name} html={current.html} />
          <p className={styles.name}>{current.name}</p>
        </div>
        {owner ? (
          <Button
            kind="outline"
            size="row"
            label="Change footer"
            onClick={() => setOpen(true)}
          />
        ) : null}
      </div>
    )
  return (
    <form
      action={action}
      aria-busy={pending}
      // A refused choice stays chosen.
      onReset={(event) => event.preventDefault()}
      className="flex w-full flex-col items-start gap-[var(--space-5)]"
    >
      <input type="hidden" name="from" value={from} />
      <fieldset className={styles.choices} disabled={!owner}>
        <legend className="sr-only">Email footer</legend>
        {choices.map(({ key, name, html }) => (
          <label key={key} className={styles.choice}>
            <FooterPreview name={name} html={html} />
            <span className={styles.name}>
              <input
                type="radio"
                name="style"
                value={key}
                defaultChecked={key === chosen}
              />
              {name}
            </span>
          </label>
        ))}
      </fieldset>
      {owner ? (
        <>
          <Field
            label="Social profile link (optional)"
            name="social"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            maxLength={1500}
            error={pending ? undefined : state.fields?.social}
          />
          <button
            type="submit"
            disabled={pending || !hydrated}
            aria-busy={pending}
            className={buttonClasses(
              'main',
              from === 'setup' ? 'focus' : 'row'
            )}
          >
            Use this footer
          </button>
        </>
      ) : null}
      <p
        aria-live="polite"
        className={
          state.error
            ? 'type-caption text-[var(--signal-ink)] empty:hidden'
            : 'type-caption text-[var(--ink)] empty:hidden'
        }
      >
        {pending ? '' : (state.error ?? state.message ?? '')}
      </p>
    </form>
  )
}

function FooterPreview({ name, html }: { name: string; html: string }) {
  return (
    <span className={styles.preview} aria-hidden="true">
      <iframe
        title={`${name} footer`}
        sandbox=""
        srcDoc={html}
        tabIndex={-1}
        loading="lazy"
      />
    </span>
  )
}
