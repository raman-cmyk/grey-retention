'use client'

import { useEffect, useMemo, useRef, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import {
  ArrowLeft,
  PanelBottom,
  Mail,
  Check,
  HelpCircle,
  ChevronDown
} from 'lucide-react'
import { PopupChat, type PopupChatHandle, type ChatTool } from './editor-chat'
import { ChatPhotoPicker } from './chat-photo-picker'
import { PopupOptimization } from './editor-optimization'
import { OfferChooser } from './offer-chooser'
import { TextArea } from './controls'
import { AdvancedSection } from './editor-advanced'
import {
  StepSettings,
  DisplaySettings,
  TeaserSettings
} from './editor-settings'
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
import {
  sendsCodeByEmail,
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
  // Preview-only switches: never saved, start from the popup's real settings.
  const [previewTeaser, setPreviewTeaser] = useState<boolean | null>(null)
  const [previewCode, setPreviewCode] = useState<boolean | null>(null)
  const router = useRouter()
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
  const [recoveryReady, setRecoveryReady] = useState(false)
  const [recovered, setRecovered] = useState(false)
  const [reloadReady, setReloadReady] = useState(false)
  const reloading = useRef(false)
  const handledServerRevision = useRef<number | null>(null)
  const [styleOpen, setStyleOpen] = useState(true)
  const reveal = template.compiled.interaction.kind === 'reveal'
  const [selectedStep, setStep] = useState<
    'teaser' | 'game' | 'ask' | 'signup' | 'success'
  >(reveal ? 'game' : content.questions.length ? 'ask' : 'signup')
  const firstStep = reveal
    ? 'game'
    : content.questions.length
      ? 'ask'
      : 'signup'
  const teaserShown = previewTeaser ?? content.display.teaser
  const step =
    (selectedStep === 'teaser' && !teaserShown) ||
    (selectedStep === 'ask' && !content.questions.length)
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
  const shownContent = showingAlternative ? alternative!.content : draftContent
  const previewContent = useMemo(
    () =>
      previewCode === null
        ? shownContent
        : { ...shownContent, success: { showCode: previewCode } },
    [shownContent, previewCode]
  )
  const [review, setReview] = useState(false)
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
        setPreviewTeaser(null)
        setPreviewCode(null)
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
      buildPopup(template.compiled, previewContent, {
        brandName: view.brandName,
        mode: 'preview'
      }),
    [template.compiled, previewContent, view.brandName]
  )
  const doc = built.document

  const change = (next: PopupContent) => {
    // A real setting change wins over a preview-only switch.
    if (next.display.teaser !== content.display.teaser) setPreviewTeaser(null)
    if (showsSuccessCode(next) !== showsSuccessCode(content))
      setPreviewCode(null)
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

  const withLists = (): PopupContent => draftContent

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
  const save = () =>
    start(async () => {
      setAnswer(await saveNow())
    })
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
    router.push(href as Parameters<typeof router.push>[0])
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
  const goLive = () =>
    start(async () => {
      let expected = revision
      if (dirty || unsavedPrefill) {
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
    ...(teaserShown
      ? [{ id: 'teaser' as const, label: 'Teaser', Icon: PanelBottom }]
      : []),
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
          <div className={styles.titleBlock}>
            <input
              className={styles.name}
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
              {word}
              {dirty
                ? ' · Unsaved changes'
                : popup.publishedRevision != null &&
                    revision > popup.publishedRevision
                  ? ' · Unpublished changes'
                  : ''}
            </span>
          </div>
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
                  change(applyBrandStyle(content, reset.content))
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
            {(['chat', 'display', 'optimize'] as const).map((id) => (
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
                  const ids = ['chat', 'display', 'optimize'] as const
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
                  : id === 'display'
                    ? 'Display'
                    : 'Optimize'}
              </button>
            ))}
          </div>
          <div
            className={styles.panelBody}
            id="popup-editor-panel"
            role="tabpanel"
            aria-labelledby={`popup-tool-${panel}`}
          >
            <div className={styles.chatPanel} hidden={panel !== 'chat'}>
              <PopupChat
                ref={chat}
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
                        maxDiscountPercent={view.maxDiscountPercent}
                        value={content.offer}
                        onChange={(offer) => change({ ...content, offer })}
                        disabled={readOnly || pending}
                        settingsHref="/settings"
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
              </button>
            ))}
          </div>
          <div
            className={styles.previewControls}
            role="group"
            aria-label="Preview only, not saved"
          >
            <span aria-hidden="true">Preview only</span>
            <label>
              <input
                type="checkbox"
                checked={teaserShown}
                disabled={!!showingAlternative}
                onChange={(e) => setPreviewTeaser(e.target.checked)}
              />
              Show teaser
            </label>
            {step === 'success' && previewContent.offer.mode === 'code' ? (
              <label>
                <input
                  type="checkbox"
                  checked={showsSuccessCode(previewContent)}
                  disabled={!!showingAlternative}
                  onChange={(e) => setPreviewCode(e.target.checked)}
                />
                Show discount code
              </label>
            ) : null}
          </div>
          <div
            className={styles.canvas}
            id="popup-step-preview"
            role="tabpanel"
            aria-labelledby={`popup-step-${step}`}
          >
            {step === 'teaser' ? (
              <TeaserPreview
                content={{
                  ...content,
                  display: { ...content.display, teaser: teaserShown }
                }}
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
                code={
                  showsSuccessCode(previewContent) &&
                  previewContent.offer.mode === 'code'
                    ? previewContent.offer.code
                    : null
                }
                title={`${name} preview`}
                previewStep={step}
                onStepChange={(next) => {
                  if (['game', 'ask', 'signup', 'success'].includes(next))
                    setStep(next as typeof step)
                }}
              />
            )}
          </div>
          {step !== 'teaser' && built.note ? (
            <p className={styles.previewNote}>{built.note}</p>
          ) : null}
        </section>
      </div>
      {blockLine && !live ? (
        <button
          type="button"
          className="type-caption self-start text-[var(--stone)] underline"
          onClick={() => {
            setPanel('chat')
            chat.current?.openTool('setup')
          }}
        >
          {blockLine}
        </button>
      ) : null}
      {leave.target ? (
        <LeaveDialog
          pending={pending}
          onSave={() => saveAndLeave(leave.target!)}
          onDiscard={() => discardAndLeave(leave.target!)}
          onStay={leave.clear}
        />
      ) : null}
      {review ? (
        <PublishReview
          blockers={blockers}
          warnings={warnings}
          emailCode={
            sendsCodeByEmail(draftContent) && draftContent.offer.mode === 'code'
              ? draftContent.offer.code
              : null
          }
          connected={
            !view.listsAreSample &&
            !view.listsError &&
            !!content.list &&
            view.lists.some((l) => l.id === content.list?.id)
          }
          pending={pending}
          onClose={() => setReview(false)}
          onFix={(field) => {
            setReview(false)
            setPanel('chat')
            chat.current?.openTool(field === 'offer' ? 'offer' : 'setup')
            setFixField(field)
          }}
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
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="gros-button-outline type-body-strong inline-flex h-[var(--control-sm)] cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-pill)] bg-[var(--white)] px-4 text-[var(--forest)] disabled:cursor-not-allowed disabled:opacity-40"
      >
        Actions <ChevronDown size={14} />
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
