'use client'

import { useActionState, useCallback, useId, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import {
  ActionButton,
  type ActionResult,
  type ServerAction
} from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import { useHydrated } from '@/components/ui/use-hydrated'
import { saveBrandColors, saveBrandFonts, saveBrandLogo } from './actions'
import { hexColor, maxColors } from './colors'

/**
 * The owner changes his look in place (UI-BRAND-6). Nothing to fill in is
 * open until he clicks: a logo is one click and a file, colors and fonts
 * open their own small form.
 */

/** Closes the form when the save worked, and says so where it was. */
function useEditor(action: ServerAction) {
  const [open, setOpen] = useState(false)
  const [saved, setSaved] = useState<string | null>(null)
  const save = useCallback(
    async (state: ActionResult, form: FormData) => {
      const result = await action(state, form)
      if (!result.error) {
        setSaved(result.message ?? null)
        setOpen(false)
      }
      return result
    },
    [action]
  )
  return {
    open,
    saved,
    save,
    start: () => {
      setSaved(null)
      setOpen(true)
    },
    cancel: () => setOpen(false)
  }
}

function Saved({ words }: { words: string | null }) {
  return (
    <p
      aria-live="polite"
      className="type-caption text-[var(--ink)] empty:hidden"
    >
      {words ?? ''}
    </p>
  )
}

/** Add or change one logo, or go back to the website's. */
export function LogoEditor({
  appearance,
  has,
  own
}: {
  appearance: 'light' | 'dark'
  has: boolean
  own: boolean
}) {
  const [state, dispatch, pending] = useActionState(saveBrandLogo, {})
  const [resetting, setResetting] = useState(false)
  const hydrated = useHydrated()
  const form = useRef<HTMLFormElement>(null)
  const id = useId()
  const words = has ? 'Change logo' : 'Add logo'
  const background = `for ${appearance} backgrounds`
  return (
    <div className="flex flex-col items-start gap-[var(--space-2)]">
      <div className="flex items-center gap-[var(--space-2)]">
        <form ref={form} action={dispatch} aria-busy={pending}>
          <input type="hidden" name="appearance" value={appearance} />
          <input
            id={id}
            type="file"
            name="logo"
            accept="image/png,image/jpeg,image/webp,image/svg+xml"
            disabled={pending || !hydrated}
            onChange={(event) => {
              if (!event.target.files?.length) return
              setResetting(false)
              form.current?.requestSubmit()
            }}
            className="peer sr-only"
          />
          <label
            htmlFor={id}
            aria-busy={pending && !resetting}
            className={`${buttonClasses('outline', 'row')} peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-[var(--forest)] peer-disabled:cursor-not-allowed peer-disabled:opacity-40`}
          >
            {words}
            <span className="sr-only"> {background}</span>
          </label>
        </form>
        {own ? (
          <form action={dispatch}>
            <input type="hidden" name="appearance" value={appearance} />
            <input type="hidden" name="reset" value="1" />
            <button
              type="submit"
              disabled={pending || !hydrated}
              aria-busy={pending && resetting}
              onClick={() => setResetting(true)}
              aria-label={`Use my website’s logo ${background}`}
              className={buttonClasses('quiet')}
            >
              Use my website’s
            </button>
          </form>
        ) : null}
      </div>
      <p
        aria-live="polite"
        className={`type-caption empty:hidden ${state.error && !pending ? 'text-[var(--signal-ink)]' : 'text-[var(--stone)]'}`}
      >
        {pending ? '' : (state.error ?? state.message ?? '')}
      </p>
    </div>
  )
}

export function Swatches({
  colors,
  main = false
}: {
  colors: readonly string[]
  /** The first one is his main color, and says so. */
  main?: boolean
}) {
  return (
    <ul className="flex flex-wrap gap-x-[var(--space-6)] gap-y-[var(--space-4)]">
      {colors.map((c, i) => (
        <li key={c} className="flex items-center gap-[var(--space-3)]">
          <span
            aria-hidden
            className="size-10 rounded-[var(--radius-sm)] border border-[var(--mist)]"
            style={{ backgroundColor: c }}
          />
          <span className="flex flex-col">
            <span className="type-body">{c.toUpperCase()}</span>
            {main && i === 0 ? (
              <span className="type-caption text-[var(--stone)]">
                Main color
              </span>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  )
}

type Draft = { key: number; value: string }

/**
 * UI-BRAND-12: which of these is his main color? One click saves it, with
 * the others after it.
 */
function MainColorPicker({
  colors,
  revision,
  words
}: {
  colors: readonly string[]
  revision: number
  words: string
}) {
  const [state, dispatch, pending] = useActionState(saveBrandColors, {})
  const [picked, setPicked] = useState<string | null>(null)
  const hydrated = useHydrated()
  return (
    <form action={dispatch} className="flex flex-col gap-[var(--space-4)]">
      <p className="type-body-strong">{words}</p>
      <input type="hidden" name="revision" value={revision} />
      {picked
        ? [picked, ...colors.filter((c) => c !== picked)].map((c) => (
            <input key={c} type="hidden" name="color" value={c} />
          ))
        : null}
      <ul className="flex flex-wrap gap-[var(--space-3)]">
        {colors.map((c) => (
          <li key={c}>
            <button
              type="submit"
              disabled={pending || !hydrated}
              aria-busy={pending && picked === c}
              aria-label={`Main color: ${c.toUpperCase()}`}
              // The picked color is in the form before the form is sent.
              onClick={() => flushSync(() => setPicked(c))}
              className="flex w-[120px] cursor-pointer flex-col gap-[var(--space-2)] rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-3)] text-left enabled:hover:bg-[var(--lime-soft)] disabled:cursor-default"
            >
              <span
                aria-hidden
                className="block h-16 w-full rounded-[var(--radius-sm)]"
                style={{ backgroundColor: c }}
              />
              <span className="type-body">{c.toUpperCase()}</span>
            </button>
          </li>
        ))}
      </ul>
      <p
        aria-live="polite"
        className="type-caption text-[var(--signal-ink)] empty:hidden"
      >
        {pending ? '' : (state.error ?? '')}
      </p>
    </form>
  )
}

/** The colors, and Edit: change, add, remove or make one the main color. */
export function ColorsEditor({
  colors: kept,
  found = [],
  main,
  revision,
  editable
}: {
  colors: readonly string[]
  /** Colors GROS found on his website. */
  found?: readonly string[]
  /** His main color; null: he picked none yet, missing: not known. */
  main?: string | null
  revision: number
  editable: boolean
}) {
  const { open, saved, save, start, cancel } = useEditor(saveBrandColors)
  const asks = editable && main === null && kept.length + found.length > 0
  const colors = asks
    ? [...new Set([...found, ...kept].flatMap((c) => hexColor(c) ?? []))].slice(
        0,
        maxColors
      )
    : kept
  const [drafts, setDrafts] = useState<Draft[]>([])
  // The version he opened: a change made meanwhile is refused, not replaced.
  const [opened, setOpened] = useState(revision)
  const next = useRef(0)
  const draft = (value: string) => ({ key: next.current++, value })
  if (!open || !editable)
    return (
      <div className="flex flex-col items-start gap-[var(--space-4)]">
        {asks ? (
          <MainColorPicker
            colors={colors}
            revision={revision}
            words={
              found.length > 1
                ? `GROS found ${found.length} colors on your website. Pick your main color.`
                : 'Pick your main color.'
            }
          />
        ) : colors.length ? (
          <Swatches colors={colors} main={!!main} />
        ) : (
          <p className="type-body text-[var(--stone)]">
            No colors yet. New emails are black on white.
          </p>
        )}
        {editable ? (
          <Button
            kind="outline"
            size="row"
            label={colors.length ? 'Edit colors' : 'Add colors'}
            onClick={() => {
              setDrafts((colors.length ? colors : ['#1d3b2f']).map(draft))
              setOpened(revision)
              start()
            }}
          />
        ) : null}
        <Saved words={saved} />
      </div>
    )
  const change = (key: number, value: string) =>
    setDrafts((all) => all.map((d) => (d.key === key ? { ...d, value } : d)))
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <ActionButton
        action={save}
        label="Save colors"
        size="row"
        fields={{ revision: String(opened) }}
      >
        <ul className="flex flex-col gap-[var(--space-3)]">
          {drafts.map((d, i) => (
            <li key={d.key} className="flex items-center gap-[var(--space-3)]">
              <input
                type="color"
                aria-label={`Pick color ${i + 1}`}
                value={hexColor(d.value) ?? '#ffffff'}
                onChange={(event) => change(d.key, event.target.value)}
                className="h-11 w-14 cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent p-0"
              />
              <input
                name="color"
                aria-label={`Color ${i + 1}`}
                value={d.value.toUpperCase()}
                maxLength={7}
                autoComplete="off"
                spellCheck={false}
                onChange={(event) => change(d.key, event.target.value)}
                className="gros-input w-[140px] bg-[var(--mist)]"
              />
              {i === 0 ? (
                <span className="type-body px-[var(--space-3)]">
                  Main color
                </span>
              ) : (
                <Button
                  kind="quiet"
                  label="Make main"
                  aria-label={`Make main: color ${i + 1}`}
                  onClick={() =>
                    setDrafts((all) => [d, ...all.filter((x) => x !== d)])
                  }
                />
              )}
              <Button
                kind="quiet"
                label="Remove"
                aria-label={`Remove: color ${i + 1}`}
                onClick={() => setDrafts((all) => all.filter((x) => x !== d))}
              />
            </li>
          ))}
        </ul>
        {drafts.length < maxColors ? (
          <div>
            <Button
              kind="outline"
              size="row"
              label="Add a color"
              onClick={() => setDrafts((all) => [...all, draft('#ffffff')])}
            />
          </div>
        ) : null}
      </ActionButton>
      <div className="-ml-[var(--space-3)]">
        <Button kind="quiet" label="Cancel" onClick={cancel} />
      </div>
    </div>
  )
}

/** The fonts in use, and Edit: which one for headings, which for text. */
export function FontsEditor({
  fonts,
  choice,
  editable
}: {
  fonts: readonly { family: string; use: string }[]
  /** Null: no fonts were read from the website, so there is no choice. */
  choice: {
    families: string[]
    heading: string | null
    body: string | null
  } | null
  editable: boolean
}) {
  const { open, saved, save, start, cancel } = useEditor(saveBrandFonts)
  const id = useId()
  if (!open || !editable || !choice)
    return (
      <div className="flex flex-col items-start gap-[var(--space-4)]">
        {fonts.length ? (
          <ul className="flex flex-col gap-[var(--space-2)]">
            {fonts.map((f) => (
              <li key={f.family} className="type-body">
                <span className="type-body-strong">{f.family}</span>
                <span className="text-[var(--stone)]"> · {f.use}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="type-body text-[var(--stone)]">
            None found on your website yet.
          </p>
        )}
        {editable && choice && choice.families.length > 1 ? (
          <Button
            kind="outline"
            size="row"
            label="Edit fonts"
            onClick={start}
          />
        ) : null}
        <Saved words={saved} />
      </div>
    )
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <ActionButton action={save} label="Save fonts" size="row">
        <div className="grid max-w-[560px] grid-cols-2 gap-[var(--space-4)]">
          {(
            [
              ['heading', 'Headings'],
              ['body', 'Text']
            ] as const
          ).map(([name, label]) => (
            <div key={name} className="flex flex-col gap-[var(--space-2)]">
              <label
                htmlFor={`${id}-${name}`}
                className="gros-field-label text-[var(--ink)]"
              >
                {label}
              </label>
              <select
                id={`${id}-${name}`}
                name={name}
                defaultValue={choice[name] ?? ''}
                className="gros-input w-full bg-[var(--mist)]"
              >
                <option value="">Same as my website</option>
                {choice.families.map((f) => (
                  <option key={f} value={f}>
                    {f}
                  </option>
                ))}
              </select>
            </div>
          ))}
        </div>
      </ActionButton>
      <div className="-ml-[var(--space-3)]">
        <Button kind="quiet" label="Cancel" onClick={cancel} />
      </div>
    </div>
  )
}
