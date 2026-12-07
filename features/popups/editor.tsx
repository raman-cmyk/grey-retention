'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { cn } from '@/lib/utils'
import {
  brandStyleReset,
  duplicateBrandPopup,
  publishBrandPopup,
  saveBrandPopup,
  setBrandPopupStatus,
  type ActionAnswer
} from './actions'
import { buildPopup, publishBlockers } from './build'
import { sourceWords, type PopupContent } from './content'
import { Answer } from './controls'
import { AdvancedSection } from './editor-advanced'
import { MainFields } from './editor-fields'
import { rowNumbers, stateWord } from './gallery'
import type { PopupEditorView } from './page-model'
import { PreviewFrame } from './preview-frame'
import type { SlotKey } from './slots'
import type { EditorSectionProps } from './ui-field'

/**
 * POP-001: the owner's popup editor. One bar at the top: the name, one
 * state word, what stops it going live (one line), the Live switch, Save
 * and a small menu (Duplicate, Archive, Reset to brand style); three
 * numbers under it. Then the preview, large, with the few fields that
 * matter beside it; everything else folds under Advanced. The Live switch
 * saves and publishes (the popup goes to Klaviyo as a form); off pauses it.
 */

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** What stops going live, in a few words, by the blocker's field. */
const blockWords: Record<string, string> = {
  offer: 'choose an offer',
  origins: 'add your website address',
  list: 'choose a Klaviyo list',
  privacyUrl: 'add your privacy policy link',
  consentText: 'add the consent wording',
  smsConsentText: 'add the SMS consent wording'
}
/** Blockers whose field sits under Advanced. */
const advancedFields = new Set([
  'origins',
  'privacyUrl',
  'consentText',
  'smsConsentText'
])

export function PopupEditor({ view }: { view: PopupEditorView }) {
  const { popup, template } = view
  const [name, setName] = useState(popup.name)
  const [content, setContent] = useState<PopupContent>(popup.content)
  const [revision, setRevision] = useState(popup.revision)
  const [dirty, setDirty] = useState(false)
  const [answer, setAnswer] = useState<ActionAnswer>({})
  const [reset, setReset] = useState<{
    content: PopupContent
    changes: string[]
  } | null>(null)
  const [pending, start] = useTransition()
  const [origins, setOrigins] = useState(content.origins.join('\n'))
  const [include, setInclude] = useState(content.display.include.join('\n'))
  const [exclude, setExclude] = useState(content.display.exclude.join('\n'))
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const reveal = template.compiled.interaction.kind === 'reveal'
  const readOnly = !view.canEdit || popup.status === 'archived'
  const word = stateWord(view.stateWords)
  const live = popup.status === 'published'

  const doc = useMemo(
    () =>
      buildPopup(template.compiled, content, {
        brandName: view.brandName,
        mode: 'preview'
      }).document,
    [template.compiled, content, view.brandName]
  )

  const change = (next: PopupContent) => {
    setContent(next)
    setDirty(true)
  }
  const touched =
    <T,>(set: (v: T) => void) =>
    (v: T) => {
      set(v)
      setDirty(true)
    }
  const setValue = (slot: SlotKey, value: string) =>
    change({
      ...content,
      values: { ...content.values, [slot]: value },
      sources: { ...content.sources, [slot]: 'owner' }
    })
  const source = (slot: SlotKey) => {
    const s = content.sources[slot]
    return s ? sourceWords[s] : sourceWords.template_default
  }
  const section: EditorSectionProps = {
    content,
    change,
    setValue,
    source,
    readOnly
  }

  const withLists = (): PopupContent => ({
    ...content,
    origins: lines(origins),
    display: {
      ...content.display,
      include: lines(include),
      exclude: lines(exclude)
    }
  })

  // What stops going live, from what is on screen now.
  const approved = useMemo(
    () => new Set(view.codes.map((c) => c.id)),
    [view.codes]
  )
  const blockers = publishBlockers(template.compiled, withLists(), approved)
  const block = blockers[0]
  const blockLine = block
    ? `To go live, ${blockWords[block.field] ?? block.message}${
        blockers.length > 1 ? ` (and ${blockers.length - 1} more)` : ''
      }.`
    : ''

  const saveNow = async () => {
    const result = await saveBrandPopup({
      id: popup.id,
      expected: revision,
      name,
      content: withLists()
    })
    if (result.revision) {
      setRevision(result.revision)
      setDirty(false)
    }
    return result
  }
  const save = () =>
    start(async () => {
      setAnswer(await saveNow())
    })
  const goLive = () =>
    start(async () => {
      let expected = revision
      if (dirty) {
        const saved = await saveNow()
        if (!saved.revision) {
          setAnswer(saved)
          return
        }
        expected = saved.revision
      }
      setAnswer(await publishBrandPopup({ id: popup.id, expected }))
    })
  const status = (action: string) =>
    start(async () => setAnswer(await setBrandPopupStatus(popup.id, action)))
  const askReset = () =>
    start(async () => {
      const result = await brandStyleReset(popup.id)
      if (result.error) setAnswer(result)
      else
        setReset({
          content: result.content as PopupContent,
          changes: result.changes ?? []
        })
    })

  const numbers = rowNumbers(view.counts)

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <Card size="small">
        <div className="flex flex-wrap items-center justify-between gap-x-[var(--space-6)] gap-y-[var(--space-3)]">
          <div className="flex min-w-0 items-baseline gap-[var(--space-3)]">
            <h2 className="type-heading min-w-0 break-words">{name}</h2>
            <span
              title={view.stateWords}
              className={cn(
                'type-body-strong shrink-0',
                word === 'Live' ? 'text-[var(--forest)]' : 'text-[var(--stone)]'
              )}
            >
              {word}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-[var(--space-3)]">
            {!readOnly ? (
              <>
                {blockLine && !live ? (
                  advancedFields.has(block!.field) ? (
                    <button
                      type="button"
                      onClick={() => {
                        setAdvancedOpen(true)
                        document
                          .getElementById('advanced')
                          ?.scrollIntoView({ block: 'start' })
                      }}
                      className="type-caption cursor-pointer text-[var(--stone)] underline"
                    >
                      {blockLine}
                    </button>
                  ) : (
                    <p className="type-caption text-[var(--stone)]">
                      {blockLine}
                    </p>
                  )
                ) : null}
                <LiveSwitch
                  on={live}
                  disabled={pending || (!live && blockers.length > 0)}
                  onChange={(next) => (next ? goLive() : status('pause'))}
                />
                <Button
                  size="row"
                  label={
                    pending ? 'Working…' : dirty ? 'Save changes' : 'Saved'
                  }
                  disabled={pending || !dirty}
                  onClick={save}
                />
                <MoreMenu
                  disabled={pending}
                  items={[
                    {
                      label: 'Duplicate',
                      run: () =>
                        start(async () =>
                          setAnswer((await duplicateBrandPopup(popup.id)) ?? {})
                        )
                    },
                    { label: 'Reset to brand style', run: askReset },
                    { label: 'Archive', run: () => status('archive') }
                  ]}
                />
              </>
            ) : view.canEdit ? (
              <Button
                kind="outline"
                size="row"
                label="Restore"
                disabled={pending}
                onClick={() => status('restore')}
              />
            ) : (
              <p className="type-caption text-[var(--stone)]">
                Only the owner or an admin can change popups.
              </p>
            )}
          </div>
        </div>
        <p className="type-body mt-[var(--space-3)] text-[var(--stone)]">
          <span className="text-[var(--ink)]">{numbers.views}</span> views ·{' '}
          <span className="text-[var(--ink)]">{numbers.signups}</span> sign-ups
          · <span className="text-[var(--ink)]">{numbers.rate}</span> rate
        </p>
        <Answer error={answer.error} message={answer.message} />
        {reset ? (
          <div
            role="dialog"
            aria-label="Reset to brand style"
            className="mt-[var(--space-4)] flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-5)]"
          >
            <p className="type-body-strong">
              {reset.changes.length
                ? `This replaces ${reset.changes.length} ${reset.changes.length === 1 ? 'value' : 'values'} with your brand data: ${reset.changes.join(', ')}.`
                : 'Your popup already matches your brand data.'}
            </p>
            <div className="flex flex-wrap gap-[var(--space-2)]">
              {reset.changes.length ? (
                <Button
                  size="row"
                  label="Replace them"
                  onClick={() => {
                    change(reset.content)
                    setReset(null)
                    setAnswer({
                      message: 'Brand style applied. Save to keep it.'
                    })
                  }}
                />
              ) : null}
              <Button
                kind="outline"
                size="row"
                label="Keep my edits"
                onClick={() => setReset(null)}
              />
            </div>
          </div>
        ) : null}
      </Card>

      <div className="grid grid-cols-1 items-start gap-[var(--space-5)] lg:grid-cols-[minmax(0,1fr)_372px]">
        <Card size="small" label="Preview">
          <PreviewFrame
            fit
            document={doc}
            code={content.offer.mode === 'code' ? content.offer.code : null}
            title={`${name} preview`}
          />
        </Card>

        <Card size="small">
          <div className="flex flex-col gap-[var(--space-5)]">
            <MainFields
              {...section}
              view={view}
              name={name}
              setName={touched(setName)}
              reveal={reveal}
            />
            <AdvancedSection
              {...section}
              view={view}
              open={advancedOpen}
              setOpen={setAdvancedOpen}
              origins={origins}
              setOrigins={touched(setOrigins)}
              include={include}
              setInclude={touched(setInclude)}
              exclude={exclude}
              setExclude={touched(setExclude)}
              revision={revision}
              dirty={dirty}
              pending={pending}
              say={(a) => start(async () => setAnswer(await a))}
            />
          </div>
        </Card>
      </div>
    </div>
  )
}

/** The one Live switch: on publishes, off pauses. */
function LiveSwitch({
  on,
  disabled,
  onChange
}: {
  on: boolean
  disabled: boolean
  onChange: (next: boolean) => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label="Live"
      disabled={disabled}
      onClick={() => onChange(!on)}
      className="inline-flex cursor-pointer items-center gap-[var(--space-2)] disabled:cursor-not-allowed disabled:opacity-40"
    >
      <span className="type-body-strong">Live</span>
      <span
        aria-hidden
        className={cn(
          'relative inline-block h-[28px] w-[48px] rounded-[var(--radius-pill)]',
          on ? 'bg-[var(--forest)]' : 'bg-[var(--line)]'
        )}
      >
        <span
          className={cn(
            'absolute top-[3px] size-[22px] rounded-[var(--radius-pill)] bg-[var(--white)]',
            on ? 'left-[23px]' : 'left-[3px]'
          )}
        />
      </span>
    </button>
  )
}

/** The small "…" menu of rare actions. */
function MoreMenu({
  items,
  disabled
}: {
  items: { label: string; run: () => void }[]
  disabled: boolean
}) {
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const away = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', away)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', away)
      document.removeEventListener('keydown', key)
    }
  }, [open])
  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-label="More actions"
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="gros-button-outline type-body-strong inline-flex size-[var(--control-sm)] cursor-pointer items-center justify-center rounded-[var(--radius-pill)] bg-[var(--white)] text-[var(--forest)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        …
      </button>
      {open ? (
        <ul
          role="menu"
          className="absolute top-[calc(100%+var(--space-2))] right-0 z-20 flex min-w-[220px] flex-col rounded-[var(--radius-md)] bg-[var(--white)] p-[var(--space-2)] shadow-[0_8px_28px_rgba(15,20,16,0.14)]"
        >
          {items.map((item) => (
            <li key={item.label} role="none">
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setOpen(false)
                  item.run()
                }}
                className="type-body w-full cursor-pointer rounded-[var(--radius-sm)] px-[var(--space-4)] py-[var(--space-3)] text-left hover:bg-[var(--mist)]"
              >
                {item.label}
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  )
}
