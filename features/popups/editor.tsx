'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import Link from 'next/link'
import {
  ArrowLeft,
  ChevronRight,
  Settings2,
  PanelBottom,
  Mail,
  Check,
  HelpCircle
} from 'lucide-react'
import { PopupChat } from './editor-chat'
import { AdvancedSection } from './editor-advanced'
import { StepSettings, DisplaySettings } from './editor-settings'
import { PublishReview } from './publish-review'
import { TeaserPreview } from './teaser-preview'
import { klaviyoFormDefinition } from './klaviyo-form'
import styles from './editor.module.css'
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
  const [styleOpen, setStyleOpen] = useState(false)
  const reveal = template.compiled.interaction.kind === 'reveal'
  const [step, setStep] = useState<
    'teaser' | 'game' | 'ask' | 'signup' | 'success'
  >(reveal ? 'game' : content.questions.length ? 'ask' : 'signup')
  const [panel, setPanel] = useState<'chat' | 'settings' | 'display'>('chat')
  const [review, setReview] = useState(false)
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
    readOnly: readOnly || pending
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
      const result = await publishBrandPopup({ id: popup.id, expected })
      setAnswer(result)
      if (!result.error) setReview(false)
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
  const warnings = useMemo(
    () =>
      klaviyoFormDefinition({
        name,
        brandName: view.brandName,
        template: template.compiled,
        content,
        reward:
          content.offer.mode === 'code'
            ? {
                code: content.offer.code,
                label: `${content.offer.percent}% off`
              }
            : null
      }).warnings,
    [name, view.brandName, template.compiled, content]
  )
  const steps = [
    { id: 'teaser' as const, label: 'Teaser', Icon: PanelBottom },
    ...(reveal
      ? [{ id: 'game' as const, label: 'Design', Icon: PanelBottom }]
      : []),
    ...(content.questions.length
      ? [{ id: 'ask' as const, label: 'Questions', Icon: HelpCircle }]
      : []),
    { id: 'signup' as const, label: 'Sign-up', Icon: Mail },
    { id: 'success' as const, label: 'Success', Icon: Check }
  ]

  return (
    <div className={styles.studio}>
      <div className={styles.top}>
        <div className={styles.identity}>
          <Link
            href="/popups"
            aria-label="Back to popups"
            className={styles.back}
          >
            <ArrowLeft size={19} />
          </Link>
          <input
            className={styles.name}
            aria-label="Popup name"
            maxLength={80}
            value={name}
            disabled={readOnly || pending}
            onChange={(e) => touched(setName)(e.target.value)}
          />
          <span className={styles.state} title={view.stateWords}>
            {word}
            {dirty ? ' · Edited' : ''}
          </span>
        </div>
        <div className={styles.actions}>
          {!readOnly ? (
            <>
              <Button
                kind="quiet"
                size="row"
                label={pending ? 'Working…' : dirty ? 'Save changes' : 'Saved'}
                disabled={pending || !dirty}
                onClick={save}
              />
              {live ? (
                <Button
                  kind="outline"
                  size="row"
                  label="Pause"
                  disabled={pending}
                  onClick={() => status('pause')}
                />
              ) : null}
              <Button
                size="row"
                label="Review & publish"
                disabled={pending}
                onClick={() => setReview(true)}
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
              label="Restore"
              onClick={() => status('restore')}
              disabled={pending}
            />
          ) : (
            <span className={styles.state}>View only</span>
          )}
        </div>
      </div>
      <Answer error={answer.error} message={answer.message} />
      {reset ? (
        <div
          className={styles.notice}
          role="region"
          aria-label="Reset to brand style"
        >
          <p>
            {reset.changes.length
              ? `Replace ${reset.changes.join(', ')} with your current brand style?`
              : 'Your popup already matches your brand style.'}
          </p>
          <div className={styles.actions}>
            {reset.changes.length ? (
              <Button
                size="row"
                label="Apply brand style"
                onClick={() => {
                  change(reset.content)
                  setReset(null)
                }}
              />
            ) : null}
            <Button
              kind="quiet"
              size="row"
              label="Keep my edits"
              onClick={() => setReset(null)}
            />
          </div>
        </div>
      ) : null}
      <div className={styles.workspace}>
        <aside className={styles.panel} aria-label="Popup editing">
          <div
            className={styles.panelTabs}
            role="tablist"
            aria-label="Editor tools"
          >
            {(['chat', 'settings', 'display'] as const).map((id) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={panel === id}
                aria-controls="popup-editor-panel"
                id={`popup-tool-${id}`}
                tabIndex={panel === id ? 0 : -1}
                onClick={() => setPanel(id)}
                onKeyDown={(e) => {
                  const ids = ['chat', 'settings', 'display'] as const
                  if (
                    !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)
                  )
                    return
                  e.preventDefault()
                  const index =
                    e.key === 'Home'
                      ? 0
                      : e.key === 'End'
                        ? 2
                        : (ids.indexOf(id) +
                            (e.key === 'ArrowRight' ? 1 : -1) +
                            ids.length) %
                          ids.length
                  const next = ids[index]!
                  setPanel(next)
                  document.getElementById(`popup-tool-${next}`)?.focus()
                }}
              >
                {id === 'chat'
                  ? 'Make changes'
                  : id === 'settings'
                    ? 'Edit details'
                    : 'Display'}
              </button>
            ))}
          </div>
          <div
            className={styles.panelBody}
            id="popup-editor-panel"
            role="tabpanel"
            aria-labelledby={`popup-tool-${panel}`}
          >
            {panel === 'chat' ? (
              <PopupChat
                id={popup.id}
                revision={revision}
                content={withLists()}
                step={step}
                disabled={readOnly || pending}
                onChange={(next) => {
                  change(next)
                  setOrigins(next.origins.join('\n'))
                  setInclude(next.display.include.join('\n'))
                  setExclude(next.display.exclude.join('\n'))
                }}
              />
            ) : panel === 'settings' ? (
              <>
                <StepSettings
                  {...section}
                  step={step}
                  view={view}
                  name={name}
                  setName={touched(setName)}
                />
                <div className={styles.styleSettings}>
                  <AdvancedSection
                    {...section}
                    part="style"
                    view={view}
                    open={styleOpen}
                    setOpen={setStyleOpen}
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
              </>
            ) : (
              <DisplaySettings
                {...section}
                view={view}
                advancedOpen={advancedOpen}
                setAdvancedOpen={setAdvancedOpen}
                origins={origins}
                setOrigins={touched(setOrigins)}
                include={include}
                setInclude={touched(setInclude)}
                exclude={exclude}
                setExclude={touched(setExclude)}
                revision={revision}
                currentContent={withLists()}
                dirty={dirty}
                pending={pending}
                say={(a) => start(async () => setAnswer(await a))}
              />
            )}
          </div>
        </aside>
        <section className={styles.visual} aria-label="Popup preview">
          <div
            className={styles.steps}
            role="tablist"
            aria-label="Visitor steps"
          >
            {steps.map(({ id, label, Icon }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={step === id}
                aria-controls="popup-step-preview"
                id={`popup-step-${id}`}
                tabIndex={step === id ? 0 : -1}
                onClick={() => setStep(id)}
                onKeyDown={(e) => {
                  if (
                    e.key === 'ArrowRight' ||
                    e.key === 'ArrowLeft' ||
                    e.key === 'Home' ||
                    e.key === 'End'
                  ) {
                    e.preventDefault()
                    const n =
                      e.key === 'Home'
                        ? 0
                        : e.key === 'End'
                          ? steps.length - 1
                          : (steps.findIndex((x) => x.id === id) +
                              (e.key === 'ArrowRight' ? 1 : -1) +
                              steps.length) %
                            steps.length
                    setStep(steps[n]!.id)
                    document
                      .getElementById(`popup-step-${steps[n]!.id}`)
                      ?.focus()
                  }
                }}
              >
                <Icon size={15} />
                {label}
                {id === 'teaser' && !content.display.teaser ? ' · Off' : ''}
              </button>
            ))}
          </div>
          <div
            className={styles.canvas}
            id="popup-step-preview"
            role="tabpanel"
            aria-labelledby={`popup-step-${step}`}
          >
            {step === 'teaser' ? (
              <TeaserPreview
                content={content}
                onOpen={() =>
                  setStep(
                    reveal
                      ? 'game'
                      : content.questions.length
                        ? 'ask'
                        : 'signup'
                  )
                }
              />
            ) : (
              <PreviewFrame
                fit
                fill
                document={doc}
                code={content.offer.mode === 'code' ? content.offer.code : null}
                title={`${name} preview`}
                previewStep={step}
                onStepChange={(next) => {
                  if (['game', 'ask', 'signup', 'success'].includes(next))
                    setStep(next as typeof step)
                }}
              />
            )}
          </div>
          <div className={styles.footer}>
            <span>
              {numbers.views} views · {numbers.signups} sign-ups ·{' '}
              {numbers.rate} rate
            </span>
            <button
              type="button"
              onClick={() => {
                setPanel('display')
              }}
            >
              <Settings2 size={13} />
              {content.display.mode === 'ai'
                ? 'AI display'
                : `${content.display.delaySeconds}s delay`}
              <ChevronRight size={13} />
            </button>
          </div>
        </section>
      </div>
      {blockLine && !live ? (
        <button
          type="button"
          className="type-caption self-start text-[var(--stone)] underline"
          onClick={() => {
            setPanel('display')
            setAdvancedOpen(true)
          }}
        >
          {blockLine}
        </button>
      ) : null}
      {review ? (
        <PublishReview
          blockers={blockers}
          warnings={warnings}
          connected={
            !view.listsAreSample &&
            !view.listsError &&
            !!content.list &&
            view.lists.some((l) => l.id === content.list?.id)
          }
          pending={pending}
          onClose={() => setReview(false)}
          onPublish={goLive}
        />
      ) : null}
    </div>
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
