'use client'

import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import { useRouter } from 'next/navigation'
import { ArrowLeft, Ellipsis, Pause, Play } from 'lucide-react'
import { PopupChat, type ChatTool } from './editor-chat'
import { PopupOptimization } from './editor-optimization'
import { approvedOfferIds } from './offer-pick'
import {
  chatView,
  fromChat,
  fromView,
  inView,
  visitorContent,
  visitorName,
  visitorsOf,
  type Visitor
} from './visitors'
import type { EditorTab, PanelProps } from './panel'
import { WordsPanel } from './panel-words'
import { OfferPanel } from './panel-offer'
import { LookPanel } from './panel-look'
import { RulesPanel, type Addresses } from './panel-rules'
import { TeaserPreview } from './teaser-preview'
import { isPopupStep, popupSteps, type PopupStep } from './steps'
import styles from './editor.module.css'
import shell from './editor-shell.module.css'
import { PopupResults } from './results'
import { StudioDialog } from './studio-dialog'
import studio from './studio.module.css'
import {
  brandStyleReset,
  duplicateBrandPopup,
  saveBrandPopup,
  setBrandPopupStatus,
  upgradeBrandPopup,
  type ActionAnswer
} from './actions'
import { buildPopup, publishBlockers } from './build'
import {
  offerCode,
  offerLabel,
  showsSuccessCode,
  sourceWords,
  type PopupContent
} from './content'
import { Answer } from './controls'
import { stateWord } from './gallery'
import type { PopupEditorView } from './page-model'
import { PreviewFrame } from './preview-frame'
import type { SlotKey } from './slots'
import type { EditorSectionProps } from './ui-field'
import { applyBrandStyle, prefillPrivacy, resetChanges } from './brand-values'
import { slotLabels } from './slots'
import {
  clearPopupDraft,
  keepPopupDraft,
  restorePopupDraft,
  stalePopupAction
} from './draft-recovery'
import { LeaveDialog, useLeaveGuard } from './leave-guard'

/**
 * POP-EDIT-001: the popup editor. The popup itself is big on the left, with
 * its pages on top; one slim column on the right holds the chat and every
 * setting, one part at a time. The next step is always in the title bar.
 */

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** Where each thing that stops going live is fixed, by its field. */
const fixTabs: Record<string, EditorTab> = {
  offer: 'offer',
  origins: 'rules',
  list: 'rules',
  privacyUrl: 'rules',
  consentText: 'rules',
  smsConsentText: 'rules'
}
/** The part each control of the chat opens. */
const toolTabs: Record<ChatTool, EditorTab> = {
  text: 'words',
  success: 'words',
  offer: 'offer',
  photo: 'look',
  style: 'look',
  setup: 'rules',
  teaser: 'rules'
}
/** GROS fills these by itself on the way to going live, when it can. */
const filledByGros = ['origins', 'list', 'privacyUrl']

/** How long each step shows while the preview plays. */
export const playMs = 2500

export function PopupEditor({ view }: { view: PopupEditorView }) {
  return (
    <PopupDraftEditor
      key={`${view.popup.id}:${view.template.version}`}
      view={view}
    />
  )
}

function PopupDraftEditor({ view }: { view: PopupEditorView }) {
  const { popup, template } = view
  const [name, setName] = useState(popup.name)
  const [content, setContent] = useState<PopupContent>(popup.content)
  const [revision, setRevision] = useState(popup.revision)
  // A fresh open is always "Saved". A prefilled privacy link joins the next save.
  const [dirty, setDirty] = useState(false)
  const [unsavedPrefill, setUnsavedPrefill] = useState(
    view.prefilledPrivacy ?? false
  )
  const [playing, setPlaying] = useState(false)
  const router = useRouter()
  const [answer, setAnswer] = useState<ActionAnswer>({})
  const [reset, setReset] = useState<{
    content: PopupContent
    changes: string[]
  } | null>(null)
  const [pending, start] = useTransition()
  const working = usePressed(pending)
  const [origins, setOrigins] = useState(content.origins.join('\n'))
  const [include, setInclude] = useState(content.display.include.join('\n'))
  const [exclude, setExclude] = useState(content.display.exclude.join('\n'))
  const [recoveryReady, setRecoveryReady] = useState(false)
  const [recovered, setRecovered] = useState(false)
  const [reloadReady, setReloadReady] = useState(false)
  const reloading = useRef(false)
  const handledServerRevision = useRef<number | null>(null)
  const pages = popupSteps(template.compiled, content)
  const firstStep = pages[0]!
  const [selectedStep, setStep] = useState<'teaser' | PopupStep>(firstStep)
  const teaserShown = content.display.teaser
  const step = (
    selectedStep === 'teaser' ? !teaserShown : !pages.includes(selectedStep)
  )
    ? firstStep
    : selectedStep
  const [panel, setPanel] = useState<EditorTab | 'optimize'>(
    popup.status === 'published' ? 'results' : 'chat'
  )
  const [fixField, setFixField] = useState<string | null>(null)
  useEffect(() => {
    if (!fixField) return
    const timer = window.setTimeout(() => {
      const field = document.querySelector<HTMLElement>(
        `[data-popup-field="${fixField}"]`
      )
      const input = field?.matches('input,textarea,select,button')
        ? field
        : field?.querySelector<HTMLElement>('input,textarea,select,button')
      input?.scrollIntoView?.({ block: 'center' })
      input?.focus()
      setFixField(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [fixField])
  useEffect(() => {
    if (!dirty) return
    const leaving = (event: BeforeUnloadEvent) => {
      if (reloading.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', leaving)
    return () => window.removeEventListener('beforeunload', leaving)
  }, [dirty])
  const [alternative, setAlternative] = useState<{
    content: PopupContent
    base: string
  } | null>(null)
  const draftContent = useMemo(
    () => ({
      ...content,
      origins: lines(origins),
      display: {
        ...content.display,
        include: lines(include),
        exclude: lines(exclude)
      }
    }),
    [content, origins, include, exclude]
  )
  const showingAlternative =
    panel === 'optimize' && alternative?.base === JSON.stringify(draftContent)
  // Whose version the preview shows and the words change (POP-OFFER-202,
  // POP-VISIT-301); a new visitor's first.
  const [seenBy, setSeenBy] = useState<Visitor | null>(null)
  const others = visitorsOf(draftContent)
  const visitor =
    seenBy && panel !== 'optimize' && others.includes(seenBy) ? seenBy : null
  const shownContent = useMemo(
    () =>
      showingAlternative
        ? alternative!.content
        : visitorContent(draftContent, visitor),
    [showingAlternative, alternative, visitor, draftContent]
  )
  const readOnly = !view.canEdit || popup.status === 'archived'
  const word = stateWord(view.stateWords)
  const live = popup.status === 'published'
  const newerSavedVersion = popup.revision > revision

  useEffect(() => {
    if (handledServerRevision.current === popup.revision) return
    if (handledServerRevision.current !== null) {
      // A confirmed Save already advanced our CAS revision. Revalidation
      // must preserve chat, panel, selected visitor step and iframe state.
      if (popup.revision <= revision) {
        handledServerRevision.current = popup.revision
        return
      }
      // Keep unsaved local work and its original CAS boundary if another
      // editor saved a newer version. Never replace it during a refresh.
      if (dirty) return
    }
    let active = true
    queueMicrotask(() => {
      if (!active) return
      const initial = handledServerRevision.current === null
      handledServerRevision.current = popup.revision
      let restored: ReturnType<typeof restorePopupDraft> = null
      if (!readOnly) {
        restored = restorePopupDraft({
          popupId: popup.id,
          revision: popup.revision,
          templateVersion: template.version
        })
      }
      if (restored) {
        setName(restored.name)
        setContent(
          prefillPrivacy(restored.content, popup.content.values.privacyUrl)
        )
        setOrigins(restored.origins)
        setInclude(restored.include)
        setExclude(restored.exclude)
        setDirty(true)
        setRecovered(true)
      } else if (!initial) {
        setName(popup.name)
        setContent(popup.content)
        setOrigins(popup.content.origins.join('\n'))
        setInclude(popup.content.display.include.join('\n'))
        setExclude(popup.content.display.exclude.join('\n'))
        setDirty(false)
        setUnsavedPrefill(view.prefilledPrivacy ?? false)
        setRecovered(false)
        setReloadReady(false)
      }
      setRevision(popup.revision)
      setRecoveryReady(true)
    })
    return () => {
      active = false
    }
  }, [
    popup.id,
    popup.revision,
    popup.name,
    popup.content,
    template.version,
    view.prefilledPrivacy,
    readOnly,
    revision,
    dirty
  ])

  useEffect(() => {
    if (!recoveryReady || !dirty || readOnly) return
    keepPopupDraft(
      { popupId: popup.id, revision, templateVersion: template.version },
      { name, content, origins, include, exclude }
    )
  }, [
    recoveryReady,
    dirty,
    readOnly,
    popup.id,
    revision,
    template.version,
    name,
    content,
    origins,
    include,
    exclude
  ])

  const built = useMemo(
    () =>
      buildPopup(template.compiled, shownContent, {
        brandName: view.brandName,
        mode: 'preview'
      }),
    [template.compiled, shownContent, view.brandName]
  )
  const doc = built.document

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
    changeViewed({
      ...viewed,
      values: { ...viewed.values, [slot]: value },
      sources: { ...viewed.sources, [slot]: 'owner' }
    })
  // The words and the chat work on the version in view.
  const viewed = inView(content, visitor)
  const changeViewed = (next: PopupContent) =>
    change(fromView(content, visitor, next))
  const source = (slot: SlotKey) => {
    const s = viewed.sources[slot]
    return s ? sourceWords[s] : sourceWords.template_default
  }
  const section: EditorSectionProps = {
    content: viewed,
    change: changeViewed,
    setValue,
    source,
    readOnly: readOnly || pending
  }

  const withLists = (): PopupContent => draftContent

  // What stops going live, from what is on screen now.
  const approved = useMemo(
    () => approvedOfferIds({ codes: view.codes, offers: view.offers }),
    [view.codes, view.offers]
  )
  const blockers = publishBlockers(template.compiled, withLists(), approved)
  const stops = blockers.filter((b) => !filledByGros.includes(b.field))
  const openTab = (tab: EditorTab, field?: string) => {
    setPlaying(false)
    setPanel(tab)
    if (field) setFixField(field)
  }
  const fix = (field: string) => openTab(fixTabs[field] ?? 'words', field)
  const openTool = (tool: ChatTool) => {
    if (tool === 'success') setStep('success')
    openTab(
      toolTabs[tool],
      tool === 'teaser' ? 'teaser' : tool === 'setup' ? 'list' : undefined
    )
  }

  const keepCurrentDraft = () =>
    keepPopupDraft(
      { popupId: popup.id, revision, templateVersion: template.version },
      { name, content, origins, include, exclude }
    )
  const saveNow = async (): Promise<ActionAnswer & { revision?: number }> => {
    keepCurrentDraft()
    try {
      const result = await saveBrandPopup({
        id: popup.id,
        expected: revision,
        name,
        content: withLists()
      })
      if (result.revision) {
        clearPopupDraft({
          popupId: popup.id,
          revision,
          templateVersion: template.version
        })
        setRevision(result.revision)
        setDirty(false)
        setUnsavedPrefill(false)
        setRecovered(false)
        setReloadReady(false)
      }
      return result
    } catch (error) {
      const backedUp = keepCurrentDraft()
      const stale = stalePopupAction(error)
      setReloadReady(stale && backedUp)
      return {
        error: stale
          ? backedUp
            ? 'The editor was updated. Your unsaved changes are backed up in this tab. Reload to continue.'
            : 'The editor was updated, but this browser could not back up your edits. Keep this tab open and try saving again.'
          : 'Your changes could not be saved. Your edits are still here. Try again.'
      }
    }
  }
  // Only the owner's own edits guard leaving, not `unsavedPrefill`: a
  // prefilled blank (the website's privacy link) is worked out again from
  // the brand's data every time the editor opens, so leaving loses nothing,
  // and a popup nobody edited shows "Saved" and never asks Save / Discard.
  // It still joins the next save, publish or duplicate.
  const leave = useLeaveGuard(dirty)
  const go = (href: string) => {
    // Some routes load as a full page; the owner already chose, so skip the browser prompt.
    reloading.current = true
    leave.clear()
    router.push(href as Parameters<typeof router.push>[0], {
      scroll: !href.startsWith('/popups')
    })
  }
  const saveForLater = () => {
    if (!dirty && !unsavedPrefill) return go('/popups')
    saveAndLeave('/popups')
  }
  const saveAndLeave = (href: string) =>
    start(async () => {
      const result = await saveNow()
      if (result.revision) go(href)
      else {
        leave.clear()
        setAnswer(result)
      }
    })
  const discardAndLeave = (href: string) => {
    clearPopupDraft({
      popupId: popup.id,
      revision,
      templateVersion: template.version
    })
    setDirty(false)
    setRecovered(false)
    go(href)
  }
  // POP-AUTO-101: going live happens on the Ready screen, after a save.
  const done = () =>
    start(async () => {
      if (dirty || unsavedPrefill) {
        const saved = await saveNow()
        if (!saved.revision) {
          setAnswer(saved)
          return
        }
      }
      go(`/popups/${popup.id}/ready`)
    })
  const status = (action: string) =>
    start(async () => setAnswer(await setBrandPopupStatus(popup.id, action)))
  const askReset = () =>
    start(async () => {
      const result = await brandStyleReset(popup.id)
      if (result.error) setAnswer(result)
      else {
        const fresh = applyBrandStyle(content, result.content as PopupContent)
        const changes = resetChanges(content, fresh).map((k) => slotLabels[k])
        if (
          JSON.stringify(content.fontFaces) !== JSON.stringify(fresh.fontFaces)
        )
          changes.push('Brand fonts')
        if (JSON.stringify(content.design) !== JSON.stringify(fresh.design))
          changes.push('Brand style')
        setReset({ content: fresh, changes })
      }
    })

  const steps = [
    ...(teaserShown ? [{ id: 'teaser' as const, label: 'Button' }] : []),
    ...pages.map((id) => ({
      id,
      label: {
        hook: 'Offer',
        game: 'Game',
        won: 'Reward',
        ask: 'Questions',
        signup: 'Email',
        phone: 'Phone',
        success: offerCode(content.offer) ? 'Your code' : 'Thanks'
      }[id]
    }))
  ]
  const at = steps.findIndex((x) => x.id === step)
  const nextStep = steps[at + 1]?.id
  // "Play it" walks the steps once, the way a shopper meets them.
  useEffect(() => {
    if (!playing) return
    const timer = window.setTimeout(() => {
      if (nextStep) setStep(nextStep)
      else setPlaying(false)
    }, playMs)
    return () => window.clearTimeout(timer)
  }, [playing, nextStep])

  const unpublished =
    live &&
    popup.publishedRevision != null &&
    revision > popup.publishedRevision
  const upgrade = () =>
    start(async () => {
      if (template.newer)
        setAnswer(
          (await upgradeBrandPopup({ id: popup.id, expected: revision })) ?? {}
        )
    })
  const addresses: Addresses = { origins, include, exclude }
  const changeAddresses = (next: Partial<Addresses>) => {
    if (next.origins !== undefined) setOrigins(next.origins)
    if (next.include !== undefined) setInclude(next.include)
    if (next.exclude !== undefined) setExclude(next.exclude)
    setDirty(true)
  }
  const parts: PanelProps = {
    ...section,
    view,
    draft: content,
    changeDraft: change,
    step,
    steps,
    goToStep: (next) => {
      setPlaying(false)
      setStep(next)
    },
    visitor
  }
  const tabs: { id: EditorTab; label: string }[] = [
    ...(live ? [{ id: 'results' as const, label: 'Results' }] : []),
    { id: 'chat', label: 'Chat' },
    { id: 'words', label: 'Words' },
    { id: 'offer', label: 'Offer' },
    { id: 'look', label: 'Look' },
    { id: 'rules', label: 'Rules' }
  ]
  const needsFix = new Set(stops.map((b) => fixTabs[b.field] ?? 'words'))

  const actions = readOnly ? (
    view.canEdit ? (
      <button
        type="button"
        className={shell.go}
        disabled={pending}
        {...working('restore')}
        onClick={() => status('restore')}
      >
        Restore
      </button>
    ) : (
      <strong className={shell.viewOnly}>View only</strong>
    )
  ) : live ? (
    <>
      <button
        type="button"
        className={shell.quiet}
        disabled={pending}
        {...working('pause')}
        onClick={() => status('pause')}
      >
        Turn off
      </button>
      <button
        type="button"
        className={shell.go}
        disabled={pending || (!dirty && !unpublished)}
        {...working('done')}
        onClick={done}
      >
        Save changes
      </button>
    </>
  ) : (
    <>
      <button
        type="button"
        className={shell.quiet}
        disabled={pending}
        {...working('later')}
        onClick={saveForLater}
      >
        Save for later
      </button>
      <button
        type="button"
        className={shell.go}
        data-fix={stops.length > 0}
        disabled={pending}
        {...working('done')}
        onClick={() => (stops.length ? fix(stops[0]!.field) : done())}
      >
        {stops.length ? `Fix ${stops.length} to go live` : 'Go live'}
      </button>
    </>
  )

  return (
    <>
      <StudioDialog
        size="editor"
        title={
          <>
            <h1 className="sr-only">{name}</h1>
            <input
              className={studio.nameInput}
              aria-label="Popup name"
              maxLength={80}
              value={name}
              disabled={readOnly || pending}
              onChange={(e) => touched(setName)(e.target.value)}
            />
            <span
              className={styles.state}
              title={view.stateWords}
              role="status"
            >
              {word === 'Draft' ? null : (
                <span className={studio.status} data-live={live}>
                  {word}
                </span>
              )}
              {dirty
                ? 'Unsaved changes'
                : unpublished
                  ? 'Saved, not on your store yet'
                  : word === 'Draft'
                    ? 'Saved'
                    : ''}
            </span>
          </>
        }
        tools={
          <>
            {actions}
            {!readOnly ? (
              <MoreMenu
                disabled={pending}
                items={[
                  {
                    label: 'Where and when it shows',
                    run: () => openTab('rules')
                  },
                  {
                    label: 'Try another version',
                    run: () => setPanel('optimize')
                  },
                  {
                    label: content.visitors?.same
                      ? 'Greet each visitor differently'
                      : 'Same words for every visitor',
                    run: () => {
                      const { same, ...words } = content.visitors ?? {}
                      change({
                        ...content,
                        visitors: same ? words : { ...words, same: true }
                      })
                    }
                  },
                  {
                    label: 'Duplicate',
                    run: () =>
                      start(async () => {
                        if (dirty || unsavedPrefill) {
                          const saved = await saveNow()
                          if (!saved.revision) {
                            setAnswer(saved)
                            return
                          }
                        }
                        setAnswer((await duplicateBrandPopup(popup.id)) ?? {})
                      })
                  },
                  { label: 'Reset to brand style', run: askReset },
                  { label: 'Archive', run: () => status('archive') }
                ]}
              />
            ) : null}
          </>
        }
      >
        <Answer error={answer.error} message={answer.message} />
        {newerSavedVersion && dirty ? (
          <p className={styles.hint} role="status">
            This popup has a newer saved version. Your unsaved edits are still
            here; they will not overwrite it.
          </p>
        ) : null}
        {recovered ? (
          <p className={styles.hint} role="status">
            Restored your unsaved changes from this tab. Save to keep them.
          </p>
        ) : null}
        {reloadReady ? (
          <div>
            <Button
              kind="outline"
              size="row"
              label="Reload editor"
              onClick={() => {
                if (keepCurrentDraft()) {
                  reloading.current = true
                  window.location.reload()
                } else {
                  setReloadReady(false)
                  setAnswer({
                    error:
                      'This browser could not back up your latest edits. Keep this tab open and try saving again.'
                  })
                }
              }}
            />
          </div>
        ) : null}
        {reset ? (
          <div
            className={studio.card}
            data-tone="warn"
            role="region"
            aria-label="Reset to brand style"
          >
            <div>
              <strong>Reset to your brand style</strong>
              <p>
                {reset.changes.length
                  ? `Replace ${reset.changes.join(', ')} with your current brand style?`
                  : 'Your popup already matches your brand style.'}
              </p>
            </div>
            {reset.changes.length ? (
              <button
                type="button"
                className={studio.pillDark}
                onClick={() => {
                  change(applyBrandStyle(content, reset.content))
                  setReset(null)
                }}
              >
                Apply brand style
              </button>
            ) : null}
            <button
              type="button"
              className={studio.pill}
              onClick={() => setReset(null)}
            >
              Keep my edits
            </button>
          </div>
        ) : null}
        <div className={shell.workspace}>
          <section className={shell.stage} aria-label="Popup preview">
            <div className={shell.stageTop}>
              <div
                className={shell.pages}
                role="tablist"
                aria-label="Visitor steps"
              >
                {steps.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={step === id}
                    aria-controls="popup-step-preview"
                    id={`popup-step-${id}`}
                    tabIndex={step === id ? 0 : -1}
                    onClick={() => {
                      setPlaying(false)
                      setStep(id)
                    }}
                    onKeyDown={(e) => {
                      if (
                        !['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(
                          e.key
                        )
                      )
                        return
                      e.preventDefault()
                      const from = steps.findIndex((x) => x.id === id)
                      const n =
                        e.key === 'Home'
                          ? 0
                          : e.key === 'End'
                            ? steps.length - 1
                            : (from +
                                (e.key === 'ArrowRight' ? 1 : -1) +
                                steps.length) %
                              steps.length
                      setPlaying(false)
                      setStep(steps[n]!.id)
                      document
                        .getElementById(`popup-step-${steps[n]!.id}`)
                        ?.focus()
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                className={shell.play}
                onClick={() => {
                  if (playing) return setPlaying(false)
                  setStep(steps[0]!.id)
                  setPlaying(true)
                }}
              >
                {playing ? (
                  <Pause size={16} aria-hidden="true" />
                ) : (
                  <Play size={16} aria-hidden="true" />
                )}
                {playing ? 'Stop' : 'Play it'}
              </button>
            </div>
            <div
              className={shell.canvas}
              id="popup-step-preview"
              role="tabpanel"
              aria-labelledby={`popup-step-${step}`}
            >
              {step === 'teaser' ? (
                <TeaserPreview
                  content={content}
                  onOpen={() => setStep(firstStep)}
                />
              ) : (
                <PreviewFrame
                  fit
                  fill
                  store={view.brandName}
                  document={doc}
                  code={
                    showsSuccessCode(shownContent)
                      ? offerCode(shownContent.offer)
                      : null
                  }
                  title={`${name} preview`}
                  previewStep={step}
                  onStepChange={(next) => {
                    if (isPopupStep(next)) setStep(next)
                  }}
                />
              )}
            </div>
            {others.length && panel !== 'optimize' ? (
              <div
                className={shell.seenBy}
                role="group"
                aria-label="Who sees it"
              >
                {[null, ...others].map((key) => {
                  const own = draftContent.groups?.find((g) => g.group === key)
                  return (
                    <button
                      key={key ?? 'new'}
                      type="button"
                      aria-pressed={visitor === key}
                      onClick={() => {
                        setPlaying(false)
                        setSeenBy(key)
                        // Their headline is on the first step.
                        setStep(firstStep)
                      }}
                    >
                      {key ? visitorName(key) : 'New visitor'}
                      {own ? <small> {offerLabel(own.offer)}</small> : null}
                    </button>
                  )
                })}
              </div>
            ) : null}
          </section>
          <aside className={shell.side} aria-label="Popup editing">
            {panel === 'optimize' ? (
              <button
                type="button"
                className={shell.back}
                onClick={() => setPanel('chat')}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                Back to chat
              </button>
            ) : (
              <div
                className={shell.tabs}
                role="tablist"
                aria-label="Parts of the editor"
              >
                {tabs.map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`popup-part-${tab.id}`}
                    aria-selected={panel === tab.id}
                    aria-controls="popup-part"
                    onClick={() => openTab(tab.id)}
                  >
                    {tab.label}
                    {needsFix.has(tab.id) ? (
                      <i role="img" aria-label="Needs a fix" />
                    ) : null}
                  </button>
                ))}
              </div>
            )}
            <div
              id="popup-part"
              className={shell.part}
              role={panel === 'optimize' ? undefined : 'tabpanel'}
              aria-labelledby={
                panel === 'optimize' ? undefined : `popup-part-${panel}`
              }
            >
              {/* The chat stays mounted: another part never loses it. */}
              <div className={shell.chat} hidden={panel !== 'chat'}>
                <PopupChat
                  id={popup.id}
                  revision={revision}
                  content={chatView(withLists(), visitor)}
                  step={step}
                  live={live}
                  testing={view.testing}
                  toFix={stops.length}
                  ready={recoveryReady}
                  disabled={readOnly || pending}
                  onOpenTool={openTool}
                  onChange={(next) => {
                    change(fromChat(content, visitor, next))
                    setOrigins(next.origins.join('\n'))
                    setInclude(next.display.include.join('\n'))
                    setExclude(next.display.exclude.join('\n'))
                  }}
                />
              </div>
              {panel === 'chat' ? null : (
                <div className={shell.settings}>
                  {panel === 'results' ? (
                    <PopupResults view={view} open setOpen={() => {}} />
                  ) : panel === 'words' ? (
                    <WordsPanel {...parts} />
                  ) : panel === 'offer' ? (
                    <OfferPanel {...parts} />
                  ) : panel === 'look' ? (
                    <LookPanel
                      {...parts}
                      dirty={dirty}
                      onUpgrade={upgrade}
                      onReset={askReset}
                    />
                  ) : panel === 'rules' ? (
                    <RulesPanel
                      {...parts}
                      addresses={addresses}
                      changeAddresses={changeAddresses}
                    />
                  ) : null}
                </div>
              )}
              <div hidden={panel !== 'optimize'}>
                <PopupOptimization
                  id={popup.id}
                  revision={revision}
                  content={withLists()}
                  step={step}
                  disabled={readOnly || pending}
                  photos={view.photos.map((p) => p.url)}
                  onPreview={setAlternative}
                  onChange={change}
                />
              </div>
            </div>
          </aside>
        </div>
      </StudioDialog>
      {leave.target ? (
        <LeaveDialog
          pending={pending}
          onSave={() => saveAndLeave(leave.target!)}
          onDiscard={() => discardAndLeave(leave.target!)}
          onStay={leave.clear}
        />
      ) : null}
    </>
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
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className={studio.round}
      >
        <Ellipsis size={20} aria-hidden="true" />
      </button>
      {open ? (
        <ul className="absolute top-[calc(100%+var(--space-2))] right-0 z-20 flex min-w-[220px] flex-col rounded-[var(--radius-md)] bg-[var(--white)] p-[var(--space-2)] shadow-[0_8px_28px_rgba(15,20,16,0.14)]">
          {items.map((item) => (
            <li key={item.label}>
              <button
                type="button"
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
