'use client'

import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import type { Route } from 'next'
import { useRouter } from 'next/navigation'
import { ArrowLeft, ChevronDown, Ellipsis, Pause, Play } from 'lucide-react'
import { PopupChat, type PopupChatHandle, type ChatTool } from './editor-chat'
import { ChatPhotoPicker } from './chat-photo-picker'
import { PopupOptimization } from './editor-optimization'
import { OfferTestEntry } from './offer-test/entry'
import { OfferChooser } from './offer-chooser'
import { approvedOfferIds, changeOffer } from './offer-pick'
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
import { TextArea } from './controls'
import { AdvancedSection } from './editor-advanced'
import {
  StepSettings,
  DisplaySettings,
  TeaserSettings
} from './editor-settings'
import { TeaserPreview } from './teaser-preview'
import { isPopupStep, popupSteps, type PopupStep } from './steps'
import styles from './editor.module.css'
import { againWords, whenWords, whereWords } from './details-words'
import { PopupResults } from './results'
import { StudioDialog } from './studio-dialog'
import studio from './studio.module.css'
import {
  brandStyleReset,
  duplicateBrandPopup,
  saveBrandPopup,
  setBrandPopupStatus,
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

/** Preview-first popup studio with contextual chat tools and explicit draft publication. */

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

/** What stops going live: its row, by the blocker's field. */
const blockRows: Record<string, { label: string; words: string }> = {
  offer: { label: 'Offer', words: 'Choose an offer' },
  origins: { label: 'Website', words: 'Add your website address' },
  list: { label: 'Emails to', words: 'Choose a Klaviyo list' },
  privacyUrl: { label: 'Privacy', words: 'Add your privacy policy link' },
  consentText: { label: 'Consent', words: 'Add the consent wording' },
  smsConsentText: { label: 'Consent', words: 'Add the SMS consent wording' }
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
  // The right column: the details (or results) fold away to leave room to chat.
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [resultsOpen, setResultsOpen] = useState(true)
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
  const [advancedOpen, setAdvancedOpen] = useState(false)
  const [recoveryReady, setRecoveryReady] = useState(false)
  const [recovered, setRecovered] = useState(false)
  const [reloadReady, setReloadReady] = useState(false)
  const reloading = useRef(false)
  const handledServerRevision = useRef<number | null>(null)
  const [styleOpen, setStyleOpen] = useState(true)
  const pages = popupSteps(template.compiled, content)
  const firstStep = pages[0]!
  const [selectedStep, setStep] = useState<'teaser' | PopupStep>(firstStep)
  const teaserShown = content.display.teaser
  const step = (
    selectedStep === 'teaser' ? !teaserShown : !pages.includes(selectedStep)
  )
    ? firstStep
    : selectedStep
  const [panel, setPanel] = useState<'chat' | 'display' | 'optimize'>('chat')
  const chat = useRef<PopupChatHandle>(null)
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
  const fix = (field: string) => {
    setPanel('chat')
    setDetailsOpen(false)
    chat.current?.openTool(field === 'offer' ? 'offer' : 'setup')
    setFixField(field)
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

  const offerWords =
    [offerLabel(content.offer), offerCode(content.offer)]
      .filter(Boolean)
      .join(' · ') || 'No offer'
  const listWords =
    content.list?.name ||
    (view.listsPartial ? 'Choose a list' : 'GROS picks your main list')
  const unpublished =
    live &&
    popup.publishedRevision != null &&
    revision > popup.publishedRevision
  const makeRoom = () => {
    setDetailsOpen(false)
    setResultsOpen(false)
  }
  const openPanel = (to: 'display' | 'optimize') => {
    makeRoom()
    setPanel(to)
  }
  const rows: {
    label: string
    value: string
    more?: string
    opens: 'offer' | 'setup' | 'display'
  }[] = [
    { label: 'Offer', value: offerWords, opens: 'offer' },
    {
      label: 'Emails to',
      value: listWords,
      more: content.list ? 'your Klaviyo' : undefined,
      opens: 'setup'
    },
    { label: 'Shows on', value: whereWords(draftContent), opens: 'display' },
    {
      label: 'When',
      value: whenWords(draftContent),
      more: againWords(draftContent),
      opens: 'display'
    }
  ]

  return (
    <>
      <StudioDialog
        size="studio"
        step={live ? undefined : 2}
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
          !readOnly ? (
            <MoreMenu
              disabled={pending}
              items={[
                {
                  label: 'Where and when it shows',
                  run: () => openPanel('display')
                },
                {
                  label: 'Try another version',
                  run: () => openPanel('optimize')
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
          ) : null
        }
        foot={
          <>
            {live ? (
              <div>
                <strong>{offerWords}</strong>
                <span>
                  {content.list
                    ? `Emails go to ${content.list.name} in your Klaviyo`
                    : ''}
                </span>
              </div>
            ) : (
              <div>
                <strong>
                  {stops.length ? 'Almost there' : 'Happy with it?'}
                </strong>
                <span>
                  GROS keeps testing small changes after it goes live. Never
                  your discount.
                </span>
              </div>
            )}
            <div className={studio.footActions}>
              {readOnly ? (
                view.canEdit ? (
                  <button
                    type="button"
                    className={studio.dark}
                    disabled={pending}
                    {...working('restore')}
                    onClick={() => status('restore')}
                  >
                    Restore
                  </button>
                ) : (
                  <strong>View only</strong>
                )
              ) : live ? (
                <>
                  <button
                    type="button"
                    className={studio.grey}
                    disabled={pending}
                    {...working('pause')}
                    onClick={() => status('pause')}
                  >
                    Turn off
                  </button>
                  <button
                    type="button"
                    className={studio.dark}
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
                    className={studio.grey}
                    disabled={pending}
                    {...working('later')}
                    onClick={saveForLater}
                  >
                    Save for later
                  </button>
                  <button
                    type="button"
                    className={studio.dark}
                    disabled={pending || stops.length > 0}
                    {...working('done')}
                    onClick={done}
                  >
                    {stops.length
                      ? `Fix ${stops.length} to go live`
                      : 'Go live'}
                  </button>
                </>
              )}
            </div>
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
        <div className={styles.workspace}>
          <section className={styles.visual} aria-label="Popup preview">
            <div className={styles.visualTop}>
              <div
                className={styles.steps}
                role="tablist"
                aria-label="Visitor steps"
                data-many={steps.length > 4}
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
                className={styles.play}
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
            {others.length && panel !== 'optimize' ? (
              <div
                className={styles.seenBy}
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
            <div
              className={styles.canvas}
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
            <div className={styles.visualFoot}>
              <span>
                {step !== 'teaser' && built.note
                  ? built.note
                  : 'Your store, the way shoppers see it'}
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={content.display.teaser}
                className={styles.switch}
                disabled={readOnly || pending || !!showingAlternative}
                onClick={() =>
                  change({
                    ...content,
                    display: {
                      ...content.display,
                      teaser: !content.display.teaser
                    }
                  })
                }
              >
                Show teaser button
                <i aria-hidden="true" />
              </button>
            </div>
          </section>
          <aside className={styles.panel} aria-label="Popup editing">
            {live ? (
              <PopupResults
                view={view}
                open={resultsOpen && panel === 'chat'}
                setOpen={(open) => {
                  setResultsOpen(open)
                  if (open) setPanel('chat')
                }}
              />
            ) : (
              <div className={styles.details}>
                {blockers
                  .filter(
                    (b) =>
                      stops.includes(b) || (b.field === 'privacyUrl' && !dirty)
                  )
                  .map((b) => (
                    <div key={b.field} className={styles.detailRow}>
                      <span>{blockRows[b.field]?.label ?? 'To fix'}</span>
                      <div className={styles.fixPill}>
                        {blockRows[b.field]?.words ?? b.message}
                        <button type="button" onClick={() => fix(b.field)}>
                          Fix
                        </button>
                      </div>
                    </div>
                  ))}
                <button
                  type="button"
                  className={styles.detailsBar}
                  aria-expanded={detailsOpen}
                  aria-controls="popup-details"
                  onClick={() => setDetailsOpen(!detailsOpen)}
                >
                  <span>Details</span>
                  <span className={styles.summary}>
                    {detailsOpen
                      ? ''
                      : [
                          offerLabel(content.offer) ?? 'No offer',
                          listWords,
                          whereWords(draftContent),
                          whenWords(draftContent)
                        ].join(' · ')}
                  </span>
                  <ChevronDown size={18} aria-hidden="true" />
                </button>
                <div
                  id="popup-details"
                  className={styles.detailRows}
                  hidden={!detailsOpen}
                >
                  {rows.map((row) => (
                    <div key={row.label} className={styles.detailRow}>
                      <span aria-hidden="true">{row.label}</span>
                      <button
                        type="button"
                        aria-label={`${row.label}: ${row.value}`}
                        onClick={() => {
                          if (row.opens === 'display')
                            return openPanel('display')
                          makeRoom()
                          setPanel('chat')
                          chat.current?.openTool(row.opens)
                        }}
                      >
                        <span>
                          {row.value}
                          {row.more ? <small> · {row.more}</small> : null}
                        </span>
                        <ChevronDown size={18} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {!readOnly && live ? (
              <OfferTestEntry
                popupId={popup.id}
                offer={content.offer}
                test={view.offerTest}
                live={live}
                dirty={dirty || unpublished}
                disabled={pending}
                onOpen={() =>
                  router.push(`/popups/${popup.id}/offer-test` as Route, {
                    scroll: false
                  })
                }
              />
            ) : null}
            <div className={styles.panelBody}>
              {panel !== 'chat' ? (
                <button
                  type="button"
                  className={styles.backToChat}
                  onClick={() => setPanel('chat')}
                >
                  <ArrowLeft size={16} aria-hidden="true" />
                  Back to chat
                </button>
              ) : null}
              <div className={styles.chatPanel} hidden={panel !== 'chat'}>
                <PopupChat
                  ref={chat}
                  id={popup.id}
                  revision={revision}
                  content={chatView(withLists(), visitor)}
                  step={step}
                  live={live}
                  testing={view.testing}
                  toFix={stops.length}
                  ready={recoveryReady}
                  disabled={readOnly || pending}
                  onEngage={makeRoom}
                  onChange={(next) => {
                    change(fromChat(content, visitor, next))
                    setOrigins(next.origins.join('\n'))
                    setInclude(next.display.include.join('\n'))
                    setExclude(next.display.exclude.join('\n'))
                  }}
                  renderTool={(tool: ChatTool) =>
                    tool === 'photo' ? (
                      <ChatPhotoPicker
                        content={content}
                        view={view}
                        disabled={readOnly || pending}
                        onChange={change}
                      />
                    ) : tool === 'offer' ? (
                      <div className={styles.inlineSettings}>
                        <OfferChooser
                          codes={view.codes}
                          offers={view.offers}
                          newVisitor={view.newVisitor}
                          value={content.offer}
                          onChange={(offer) =>
                            change(changeOffer(content, offer, view))
                          }
                          disabled={readOnly || pending}
                        />
                      </div>
                    ) : tool === 'teaser' ? (
                      <TeaserSettings {...section} />
                    ) : tool === 'style' ? (
                      <div className={styles.inlineSettings}>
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
                    ) : (
                      <>
                        <StepSettings
                          {...section}
                          step={
                            tool === 'setup'
                              ? 'signup'
                              : tool === 'success'
                                ? 'success'
                                : step
                          }
                          view={view}
                          name={name}
                          setName={touched(setName)}
                        />
                        {tool === 'setup' ? (
                          <div className={styles.inlineSettings}>
                            <TextArea
                              label="Websites allowed to show it (one per line)"
                              data-popup-field="origins"
                              rows={2}
                              value={origins}
                              disabled={readOnly || pending}
                              onChange={(e) =>
                                touched(setOrigins)(e.target.value)
                              }
                            />
                          </div>
                        ) : null}
                      </>
                    )
                  }
                />
              </div>
              <div hidden={panel !== 'display'}>
                {panel === 'display' ? (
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
                ) : null}
              </div>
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
