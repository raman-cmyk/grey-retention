'use client'

import { usePressed } from '@/components/ui/use-pressed'
import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  Monitor,
  Pause,
  Play,
  Redo2,
  Smartphone,
  Undo2
} from 'lucide-react'
import { PopupChat, type ChatTool } from './editor-chat'
import { EditorMenu } from './editor-menu'
import { EditorNotice, type NoticeButton } from './editor-notice'
import { filledByGros, fixTab, toolTabs } from './editor-parts'
import { EditorTabs } from './editor-tabs'
import { PopupOptimization } from './editor-optimization'
import { mergeEdit, same } from './draft-history'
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
import { OfferTestEntry } from './offer-test/entry'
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
import { stateWord } from './gallery'
import type { PopupEditorView } from './page-model'
import { editTarget, focusField } from './edit-map'
import { PreviewFrame, type PreviewDevice } from './preview-frame'
import type { SlotKey } from './slots'
import type { EditorSectionProps } from './ui-field'
import { applyBrandStyle } from './brand-values'
import { isRedirect, stalePopupAction, type PopupDraft } from './draft-recovery'
import { LeaveDialog, useLeaveGuard } from './leave-guard'
import { useEditorKeys } from './use-editor-keys'
import { usePopupDraft, type SaveAnswer } from './use-popup-draft'

/**
 * POP-EDIT-001: the popup editor. The popup itself is big on the left, with
 * its pages on top; one slim column on the right holds the chat and every
 * setting, one part at a time. The next step is always in the title bar.
 */

/** How long each step shows while the preview plays. */
export const playMs = 2500

type Notice = {
  text: string
  tone?: 'done' | 'bad'
  buttons?: NoticeButton[]
  /** A message about this change only: gone with the next one. */
  about?: PopupDraft
}

export function PopupEditor({ view }: { view: PopupEditorView }) {
  // Kept here: moving to a newer style starts the editor below again.
  const [notice, setNotice] = useState<(Notice & { popup: string }) | null>(
    null
  )
  const { id } = view.popup
  return (
    <PopupDraftEditor
      key={`${id}:${view.template.version}`}
      view={view}
      notice={notice?.popup === id ? notice : null}
      tell={(next) => setNotice(next && { ...next, popup: id })}
    />
  )
}

function PopupDraftEditor({
  view,
  notice,
  tell
}: {
  view: PopupEditorView
  notice: Notice | null
  tell: (notice: Notice | null) => void
}) {
  const { popup, template, open } = view
  const readOnly = !view.canEdit || popup.status === 'archived'
  const live = popup.status === 'published'
  const word = stateWord(view.stateWords)
  const router = useRouter()
  const edit = usePopupDraft(view, readOnly)
  const { name, content, draftContent, revision, dirty } = edit
  const told = notice?.about && notice.about !== edit.draft ? null : notice
  const [pending, start] = useTransition()
  const [opening, startOpening] = useTransition()
  const busy = pending || opening
  const working = usePressed(busy)
  const [backHidden, setBackHidden] = useState(false)
  const nameField = useRef<HTMLInputElement>(null)

  const touched = useEditorKeys({
    undo: () => (readOnly || busy ? undefined : edit.undo()),
    redo: () => (readOnly || busy ? undefined : edit.redo()),
    save: () => saveHere()
  })
  const change = (next: PopupContent) => {
    touched()
    edit.change({ content: next })
  }

  const [playing, setPlaying] = useState(false)
  const [device, setDevice] = useState<PreviewDevice>('desktop')
  const pages = popupSteps(template.compiled, content)
  const firstStep = pages[0]!
  const [selectedStep, setStep] = useState<'teaser' | PopupStep>(
    open?.page ?? firstStep
  )
  const teaserShown = content.display.teaser
  const step = (
    selectedStep === 'teaser' ? !teaserShown : !pages.includes(selectedStep)
  )
    ? firstStep
    : selectedStep

  const [openPart, setPanel] = useState<EditorTab | 'optimize'>(
    open?.part ?? (live ? 'results' : 'chat')
  )
  // A popup turned off has no Results part any more.
  const panel = openPart === 'results' && !live ? 'chat' : openPart
  const part = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (part.current) part.current.scrollTop = 0
  }, [panel])
  const [fixField, setFixField] = useState<string | null>(open?.field ?? null)
  useEffect(() => {
    if (!fixField) return
    const timer = window.setTimeout(() => {
      focusField(fixField)
      setFixField(null)
    }, 0)
    return () => window.clearTimeout(timer)
  }, [fixField])

  const [alternative, setAlternative] = useState<{
    content: PopupContent
    base: string
  } | null>(null)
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
  const built = useMemo(
    () =>
      buildPopup(template.compiled, shownContent, {
        brandName: view.brandName,
        mode: 'preview',
        editable: !readOnly
      }),
    [template.compiled, shownContent, view.brandName, readOnly]
  )
  const doc = built.document

  // The words and the chat work on the version in view.
  const viewed = inView(content, visitor)
  const changeViewed = (next: PopupContent) =>
    change(fromView(content, visitor, next))
  const section: EditorSectionProps = {
    content: viewed,
    change: changeViewed,
    setValue: (slot: SlotKey, value: string) =>
      changeViewed({
        ...viewed,
        values: { ...viewed.values, [slot]: value },
        sources: { ...viewed.sources, [slot]: 'owner' }
      }),
    source: (slot: SlotKey) =>
      sourceWords[viewed.sources[slot] ?? 'template_default'],
    readOnly: readOnly || busy
  }
  /**
   * GROS's edit goes on the draft as it is when the answer comes: what the
   * owner changed in the meantime stays.
   */
  const applyFromChat = (
    before: PopupContent,
    after: PopupContent,
    who: Visitor | null
  ) => {
    const now = edit.now()
    const next = mergeEdit(before, after, chatView(now.content, who))
    if (!next) return false
    const whole = fromChat(now.content, who, next)
    const typed = now.draft.content
    const { include, exclude } = whole.display
    edit.change({
      // The addresses live in their own boxes, as he typed them.
      content: {
        ...whole,
        origins: typed.origins,
        display: {
          ...whole.display,
          include: typed.display.include,
          exclude: typed.display.exclude
        }
      },
      ...(same(whole.origins, now.content.origins)
        ? {}
        : { origins: whole.origins.join('\n') }),
      ...(same(include, now.content.display.include)
        ? {}
        : { include: include.join('\n') }),
      ...(same(exclude, now.content.display.exclude)
        ? {}
        : { exclude: exclude.join('\n') })
    })
    return true
  }

  // What stops going live, from what is on screen now.
  const approved = useMemo(
    () => approvedOfferIds({ codes: view.codes, offers: view.offers }),
    [view.codes, view.offers]
  )
  const stops = publishBlockers(
    template.compiled,
    draftContent,
    approved
  ).filter((b) => !filledByGros.includes(b.field))
  const openTab = (tab: EditorTab, field?: string) => {
    setPlaying(false)
    setPanel(tab)
    if (field) setFixField(field)
  }
  const openTool = (tool: ChatTool) => {
    if (tool === 'success') setStep('success')
    openTab(
      toolTabs[tool],
      tool === 'teaser' ? 'teaser' : tool === 'setup' ? 'list' : undefined
    )
  }

  // ------------------------------------------------------------- saving

  const bad = (text: string, buttons?: NoticeButton[], about?: PopupDraft) =>
    tell({ text, tone: 'bad', buttons, about })
  const report = (result: ActionAnswer | undefined | void) => {
    if (result?.error) bad(result.error)
    else tell(result?.message ? { text: result.message } : null)
  }
  const reload = () => {
    if (edit.backUp()) {
      edit.allowLeave()
      window.location.reload()
    } else
      bad(
        'This browser could not back up your latest edits. Keep this tab open and try saving again.'
      )
  }
  /** Saves; says what went wrong and returns false when it did not work. */
  const saved = async (): Promise<boolean> => {
    const result: SaveAnswer = await edit.save()
    if (result.revision) return true
    bad(
      result.error ?? 'Your changes could not be saved. Try again.',
      result.reload
        ? [{ label: 'Reload editor', run: reload }]
        : result.signIn
          ? [{ label: 'Sign in', run: () => window.open('/login', '_blank') }]
          : undefined,
      // Gone once he types a name again.
      edit.now().draft.name.trim() ? undefined : edit.now().draft
    )
    if (!edit.now().draft.name.trim()) nameField.current?.focus()
    // Saved somewhere else first: bring that version in, to choose from. Not
    // without a connection: a refresh would then take the editor away.
    else if (result.refused) router.refresh()
    return false
  }
  const savedFirst = async () => !edit.unsaved || (await saved())
  // Not a transition: the button must show at once that it works, and he can
  // keep typing meanwhile.
  const saveAndStay = async () => {
    try {
      if (await saved()) tell(null)
    } catch {
      // Signed out: the app is already on its way to the sign-in page.
      bad('Please sign in again. Your changes are kept in this tab.')
    }
  }
  const saveHere = () => {
    if (readOnly || busy || !edit.unsaved) return
    void saveAndStay()
  }
  /** Runs one action; a lost connection never takes the editor away. */
  const attempt = (run: () => Promise<void>) =>
    start(async () => {
      try {
        await run()
      } catch (error) {
        if (isRedirect(error)) {
          edit.allowLeave()
          throw error
        }
        bad(
          stalePopupAction(error)
            ? 'The editor was updated. Reload to continue.'
            : 'That did not work. Check your connection and try again.',
          stalePopupAction(error)
            ? [{ label: 'Reload editor', run: reload }]
            : undefined
        )
      }
    })

  // Only the owner's own edits guard leaving, not a blank GROS filled in: the
  // website's privacy link is worked out again every time the editor opens,
  // so leaving loses nothing. It still joins the next save.
  const leave = useLeaveGuard(dirty)
  const go = (href: string) => {
    // Some routes load as a full page; the owner already chose, so skip the browser prompt.
    edit.allowLeave()
    leave.clear()
    startOpening(() =>
      router.push(href as Parameters<typeof router.push>[0], {
        scroll: !href.startsWith('/popups')
      })
    )
  }
  const saveAndLeave = (href: string) =>
    attempt(async () => {
      if (await saved()) go(href)
      else leave.clear()
    })
  const discardAndLeave = (href: string) => {
    edit.discard()
    go(href)
  }
  // POP-AUTO-101: going live happens on the Ready screen, after a save.
  const goLive = () =>
    attempt(async () => {
      if (await savedFirst()) go(`/popups/${popup.id}/ready`)
    })
  const setStatus = (action: 'pause' | 'archive' | 'restore') =>
    attempt(async () => {
      // An archived popup cannot be saved: keep his last edits first.
      if (action === 'archive' && !(await savedFirst())) return
      const result = await setBrandPopupStatus(popup.id, action)
      report({
        ...result,
        message: result.message?.replace(
          /^Off\./,
          'It is off. Your store no longer shows it.'
        )
      })
    })
  const duplicate = () =>
    attempt(async () => {
      if (await savedFirst()) report(await duplicateBrandPopup(popup.id))
    })
  const upgrade = () =>
    attempt(async () => {
      if (!template.newer || !(await savedFirst())) return
      report(
        await upgradeBrandPopup({
          id: popup.id,
          expected: edit.now().revision
        })
      )
    })
  const resetStyle = () =>
    attempt(async () => {
      const result = await brandStyleReset(popup.id)
      if (result.error) return report(result)
      const fresh = result.content as PopupContent
      const now = edit.now().draft.content
      const next = {
        ...applyBrandStyle(now, fresh),
        // The crop belongs to the picture it was made for.
        imageFocus: fresh.imageFocus
      }
      if (same(now, next))
        return tell({ text: 'It already matches your brand style.' })
      edit.change({ content: next })
      tell({
        text: 'Back to your brand style.',
        about: edit.now().draft,
        buttons: [
          {
            label: 'Undo',
            run: () => {
              edit.undo()
              tell(null)
            }
          }
        ]
      })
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
  const addresses: Addresses = {
    origins: edit.origins,
    include: edit.include,
    exclude: edit.exclude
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

  const actions = readOnly ? (
    view.canEdit ? (
      <button
        type="button"
        className={shell.go}
        disabled={busy}
        {...working('restore')}
        onClick={() => setStatus('restore')}
      >
        Restore
      </button>
    ) : (
      <strong className={shell.viewOnly}>View only</strong>
    )
  ) : (
    <>
      <div className={shell.history}>
        <button
          type="button"
          aria-label="Undo"
          title="Undo"
          disabled={busy || !edit.canUndo}
          onClick={edit.undo}
        >
          <Undo2 size={19} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Redo"
          title="Redo"
          disabled={busy || !edit.canRedo}
          onClick={edit.redo}
        >
          <Redo2 size={19} aria-hidden="true" />
        </button>
      </div>
      <button
        type="button"
        className={shell.quiet}
        disabled={busy || edit.saving || !dirty}
        aria-busy={edit.saving && !busy}
        onClick={saveHere}
      >
        Save
      </button>
      <button
        type="button"
        className={shell.go}
        data-fix={stops.length > 0}
        disabled={busy || (live && !dirty && !unpublished && !stops.length)}
        {...working('live')}
        onClick={() =>
          stops.length
            ? openTab(fixTab(stops[0]!.field), stops[0]!.field)
            : goLive()
        }
      >
        {stops.length
          ? `Fix ${stops.length} to go live`
          : live
            ? 'Update live popup'
            : 'Go live'}
      </button>
      <EditorMenu
        disabled={busy}
        items={[
          { label: 'Try another version', run: () => setPanel('optimize') },
          { label: 'Reset to brand style', run: resetStyle },
          { label: 'Duplicate', run: duplicate },
          ...(live
            ? [{ label: 'Turn off', run: () => setStatus('pause') }]
            : []),
          { label: 'Archive', run: () => setStatus('archive') }
        ]}
      />
    </>
  )
  const stateNote = dirty
    ? 'Unsaved changes'
    : unpublished
      ? 'Saved, not on your store yet'
      : word === 'Draft'
        ? 'Saved'
        : ''

  return (
    <>
      <StudioDialog
        size="editor"
        title={
          <>
            <h1 className="sr-only">{name || 'Popup'}</h1>
            <input
              ref={nameField}
              className={`${studio.nameInput} ${shell.name}`}
              aria-label="Popup name"
              placeholder="Name this popup"
              maxLength={80}
              value={name}
              aria-invalid={!name.trim() || undefined}
              disabled={readOnly || busy}
              onChange={(e) => {
                touched()
                edit.change({ name: e.target.value })
              }}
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
              {stateNote}
            </span>
          </>
        }
        tools={actions}
      >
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
              <div
                className={shell.sizes}
                role="group"
                aria-label="Preview size"
              >
                {(
                  [
                    ['desktop', 'Desktop', Monitor],
                    ['mobile', 'Mobile', Smartphone]
                  ] as const
                ).map(([id, label, Icon]) => (
                  <button
                    key={id}
                    type="button"
                    title={label}
                    aria-label={label}
                    aria-pressed={device === id}
                    onClick={() => setDevice(id)}
                  >
                    <Icon size={18} aria-hidden="true" />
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
                  content={shownContent}
                  device={device}
                  store={view.brandName}
                  onOpen={() => setStep(firstStep)}
                />
              ) : (
                <PreviewFrame
                  fill
                  device={device}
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
                  onEdit={(slot, question) => {
                    const { tab, field } = editTarget(slot, question)
                    openTab(tab, field)
                  }}
                  onEvent={(type, { reason }) => {
                    if (type !== 'close') return
                    setPlaying(false)
                    // Like on the store: closing leaves the button behind,
                    // unless the shopper signed up.
                    if (
                      teaserShown &&
                      reason !== 'done' &&
                      content.display.teaserTiming !== 'before'
                    )
                      setStep('teaser')
                  }}
                  closedAction={
                    teaserShown || readOnly ? null : (
                      <button
                        type="button"
                        onClick={() => {
                          change({
                            ...content,
                            display: { ...content.display, teaser: true }
                          })
                          setStep('teaser')
                        }}
                      >
                        Add a button to reopen it
                      </button>
                    )
                  }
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
              <EditorTabs
                tabs={[
                  ...(live ? (['results'] as const) : []),
                  'chat',
                  'words',
                  'offer',
                  'look',
                  'rules'
                ]}
                open={panel}
                needsFix={new Set(stops.map((b) => fixTab(b.field)))}
                onOpen={openTab}
              />
            )}
            <div
              ref={part}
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
                  content={chatView(draftContent, visitor)}
                  visitor={visitor}
                  step={step}
                  shown={panel === 'chat'}
                  live={live}
                  testing={view.testing}
                  toFix={stops.length}
                  ready={edit.ready}
                  disabled={readOnly || busy}
                  onOpenTool={openTool}
                  onApply={applyFromChat}
                />
              </div>
              {panel === 'chat' || panel === 'optimize' ? null : (
                <div className={shell.settings}>
                  {panel === 'results' ? (
                    <PopupResults view={view} />
                  ) : panel === 'words' ? (
                    <WordsPanel {...parts} />
                  ) : panel === 'offer' ? (
                    <OfferPanel
                      {...parts}
                      offerTest={
                        readOnly ? null : (
                          <OfferTestEntry
                            popupId={popup.id}
                            offer={content.offer}
                            test={view.offerTest}
                            live={live}
                            dirty={dirty || unpublished}
                            disabled={pending}
                            onOpen={() =>
                              attempt(async () => {
                                if (await savedFirst())
                                  go(`/popups/${popup.id}/offer-test`)
                              })
                            }
                          />
                        )
                      }
                    />
                  ) : panel === 'look' ? (
                    <LookPanel
                      {...parts}
                      dirty={dirty}
                      onUpgrade={upgrade}
                      onReset={resetStyle}
                    />
                  ) : panel === 'rules' ? (
                    <RulesPanel
                      {...parts}
                      addresses={addresses}
                      changeAddresses={(next) => {
                        touched()
                        edit.change(next)
                      }}
                    />
                  ) : null}
                </div>
              )}
              <div className={shell.settings} hidden={panel !== 'optimize'}>
                <PopupOptimization
                  id={popup.id}
                  revision={revision}
                  content={draftContent}
                  step={step}
                  disabled={readOnly || busy}
                  photos={view.photos.map((p) => p.url)}
                  onPreview={setAlternative}
                  onChange={change}
                />
              </div>
            </div>
          </aside>
          <div className={shell.notices}>
            {edit.newerSaved ? (
              <EditorNotice
                text="This popup has a newer saved version."
                buttons={[
                  {
                    label: 'Save mine',
                    run: () => {
                      edit.keepMine()
                      void saveAndStay()
                    }
                  },
                  {
                    label: 'Use the newer one',
                    run: () => {
                      edit.discard()
                      tell(null)
                    }
                  }
                ]}
              />
            ) : edit.recovered && !told && !backHidden ? (
              <EditorNotice
                text="Restored your unsaved changes from this tab."
                buttons={[{ label: 'Discard them', run: edit.discard }]}
                onClose={() => setBackHidden(true)}
              />
            ) : null}
            {told && !edit.newerSaved ? (
              <EditorNotice
                text={told.text}
                tone={told.tone}
                buttons={told.buttons}
                onClose={() => tell(null)}
              />
            ) : null}
          </div>
        </div>
      </StudioDialog>
      {leave.target ? (
        <LeaveDialog
          pending={busy}
          onSave={() => saveAndLeave(leave.target!)}
          onDiscard={() => discardAndLeave(leave.target!)}
          onStay={leave.clear}
        />
      ) : null}
    </>
  )
}
