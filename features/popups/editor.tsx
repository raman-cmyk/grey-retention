'use client'

import { useMemo, useState, useTransition } from 'react'
import { Button } from '@/components/gros/button'
import { Card } from '@/components/gros/card'
import { Field } from '@/components/gros/input'
import {
  brandStyleReset,
  checkInstall,
  duplicateBrandPopup,
  publishBrandPopup,
  saveBrandPopup,
  setBrandPopupStatus,
  upgradeBrandPopup,
  type ActionAnswer,
  type InstallCheck
} from './actions'
import { buildPopup } from './build'
import { offerLabel, sourceWords, type PopupContent } from './content'
import { Answer } from './controls'
import { popupSteps } from './gallery'
import { OfferChooser } from './offer-chooser'
import type { PopupEditorView } from './page-model'
import { PreviewFrame } from './preview-frame'
import type { SlotKey } from './slots'
import { LookSection, WordsSection } from './ui-editor-look'
import { DisplaySection, WebsitesSection } from './ui-editor-rules'
import { QuestionsSection, SignupsSection } from './ui-editor-signups'
import type { EditorSectionProps } from './ui-field'
import { InstallCard, ResultsCard } from './ui-install'
import { StepRail } from './ui-steps'

/**
 * POP-001: the owner's popup editor, step 2 "Make it yours" and step 3 "Go
 * live". One action bar at the top (the state in words, Save, Publish,
 * Pause, Duplicate, Archive); the controls on the left in the order the
 * owner needs them (what blocks going live, offer, questions, words, look,
 * sign-ups, when it shows, websites, install); the preview beside them,
 * re-rendered as they type in the same sandboxed frame the website uses.
 * Save keeps a revision; Publish sends only the saved revision to the
 * website, once offer, list, consent and websites are in order.
 */

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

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
  const [install, setInstall] = useState<InstallCheck | null>(null)
  const [origins, setOrigins] = useState(content.origins.join('\n'))
  const [include, setInclude] = useState(content.display.include.join('\n'))
  const [exclude, setExclude] = useState(content.display.exclude.join('\n'))
  const reveal = template.compiled.interaction.kind === 'reveal'
  const readOnly = !view.canEdit || popup.status === 'archived'
  const live = popup.status === 'published' || popup.status === 'paused'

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

  const save = () =>
    start(async () => {
      const result = await saveBrandPopup({
        id: popup.id,
        expected: revision,
        name,
        content: withLists()
      })
      setAnswer(result)
      if (result.revision) {
        setRevision(result.revision)
        setDirty(false)
      }
    })
  const publish = () =>
    start(async () => {
      if (dirty) {
        setAnswer({ error: 'Save your changes first, then publish.' })
        return
      }
      setAnswer(await publishBrandPopup({ id: popup.id, expected: revision }))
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

  const offerWords =
    content.offer.mode === 'code'
      ? `${content.offer.code} (${offerLabel(content.offer)})`
      : 'no discount, sign-up only'

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <StepRail steps={popupSteps} current={live ? 2 : 1} />

      <div className="z-10 lg:sticky lg:top-[var(--space-3)]">
        <Card size="small">
          <div className="flex flex-wrap items-center justify-between gap-[var(--space-4)]">
            <div className="flex min-w-0 flex-col gap-[var(--space-1)]">
              <p className="type-body-strong">{view.stateWords}</p>
              <p className="type-caption text-[var(--stone)]">
                {template.title} version {template.version} · {view.counts}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-[var(--space-2)]">
              {!readOnly ? (
                <>
                  <Button
                    kind="quiet"
                    label="Reset to brand style"
                    disabled={pending}
                    onClick={askReset}
                  />
                  <Button
                    kind="quiet"
                    label="Duplicate"
                    disabled={pending}
                    onClick={() =>
                      start(async () =>
                        setAnswer((await duplicateBrandPopup(popup.id)) ?? {})
                      )
                    }
                  />
                  <Button
                    kind="quiet"
                    label="Archive"
                    disabled={pending}
                    onClick={() => status('archive')}
                  />
                  {popup.status === 'published' ? (
                    <Button
                      kind="outline"
                      size="row"
                      label="Pause"
                      disabled={pending}
                      onClick={() => status('pause')}
                    />
                  ) : null}
                  {popup.status === 'paused' ? (
                    <Button
                      kind="outline"
                      size="row"
                      label="Resume"
                      disabled={pending}
                      onClick={() => status('resume')}
                    />
                  ) : null}
                  <Button
                    kind="outline"
                    size="row"
                    label="Publish"
                    disabled={pending}
                    onClick={publish}
                  />
                  <Button
                    size="row"
                    label={
                      pending ? 'Working…' : dirty ? 'Save changes' : 'Saved'
                    }
                    disabled={pending || !dirty}
                    onClick={save}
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
              ) : null}
            </div>
          </div>
          <Answer error={answer.error} message={answer.message} />
          {reset ? (
            <div
              role="dialog"
              aria-label="Reset to brand style"
              className="mt-[var(--space-4)] flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-5)]"
            >
              <p className="type-body-strong">
                {reset.changes.length
                  ? `Reset would replace ${reset.changes.length} ${reset.changes.length === 1 ? 'value' : 'values'} with your current brand data:`
                  : 'Your popup already matches your brand data.'}
              </p>
              {reset.changes.length ? (
                <p className="type-body">{reset.changes.join(', ')}</p>
              ) : null}
              <p className="type-caption text-[var(--stone)]">
                Your offer, list, display rules and websites stay as they are.
                Nothing is saved until you press Save changes.
              </p>
              <div className="flex flex-wrap gap-[var(--space-2)]">
                {reset.changes.length ? (
                  <Button
                    size="row"
                    label="Replace these values"
                    onClick={() => {
                      change(reset.content)
                      setReset(null)
                      setAnswer({
                        message:
                          'Brand style applied. Check the preview, then save.'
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
      </div>

      <div className="grid grid-cols-1 items-start gap-[var(--space-5)] lg:grid-cols-[minmax(0,1fr)_minmax(0,44%)]">
        <div className="flex flex-col gap-[var(--space-5)]">
          <Card>
            <div className="flex flex-col gap-[var(--space-4)]">
              <Field
                label="Popup name"
                value={name}
                maxLength={80}
                disabled={readOnly}
                onChange={(e) => touched(setName)(e.target.value)}
              />
              {readOnly ? (
                <p className="type-body text-[var(--stone)]">
                  {view.canEdit
                    ? 'Archived. Restore it to edit.'
                    : 'Only the owner or an admin can change popups.'}
                </p>
              ) : null}
              {template.newer ? (
                <div className="flex flex-wrap items-center justify-between gap-[var(--space-3)]">
                  <p className="type-body">
                    Version {template.newer} of this style is out. Your popup
                    stays on version {template.version} until you upgrade.
                  </p>
                  {!readOnly ? (
                    <Button
                      kind="outline"
                      size="row"
                      label={`Upgrade to version ${template.newer}`}
                      disabled={pending || dirty}
                      onClick={() =>
                        start(async () =>
                          setAnswer(
                            await upgradeBrandPopup({
                              id: popup.id,
                              expected: revision
                            })
                          )
                        )
                      }
                    />
                  ) : null}
                </div>
              ) : null}
            </div>
          </Card>

          {view.attention.length ? (
            <Card label="Needs your attention">
              <div className="flex flex-col gap-[var(--space-3)]">
                <h2 className="type-heading">Before it can go live</h2>
                <ul className="flex flex-col gap-[var(--space-2)] pl-[var(--space-5)]">
                  {view.attention.map((a, i) => (
                    <li key={i} className="type-body list-disc">
                      {a.message}
                      {a.field === 'offer' ? (
                        <>
                          {' '}
                          <a className="underline" href="/settings">
                            Open offers in Settings
                          </a>
                        </>
                      ) : null}
                    </li>
                  ))}
                </ul>
                <p className="type-caption text-[var(--stone)]">
                  From your last save.
                </p>
              </div>
            </Card>
          ) : null}

          <Card>
            <div className="flex flex-col gap-[var(--space-1)]">
              <h2 className="type-heading">Offer</h2>
              <p className="type-body text-[var(--stone)]">
                One of your own active discount codes, or no discount. GROS
                never makes up a code.
              </p>
            </div>
            <OfferChooser
              codes={view.codes}
              maxDiscountPercent={view.maxDiscountPercent}
              value={content.offer}
              onChange={(offer) => change({ ...content, offer })}
              disabled={readOnly}
              settingsHref="/settings"
            />
            <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
              Shown on the cards, the sign-up and the success screen:{' '}
              {offerWords}.
              {content.offer.mode === 'none' &&
              template.compiled.boundSlots.includes('offerValue')
                ? ' This style shows a reward, so it cannot be published without an offer.'
                : ''}
            </p>
          </Card>

          <QuestionsSection {...section} brandName={view.brandName} />

          <Card>
            <WordsSection
              {...section}
              reveal={reveal}
              hasQuestions={content.questions.length > 0}
            />
          </Card>

          <Card>
            <LookSection
              {...section}
              fonts={view.fonts}
              photos={view.photos}
              brandLogo={view.brandLogo}
            />
          </Card>

          <SignupsSection {...section} view={view} />

          <Card>
            <DisplaySection
              content={content}
              change={change}
              readOnly={readOnly}
              include={include}
              exclude={exclude}
              setInclude={touched(setInclude)}
              setExclude={touched(setExclude)}
            />
          </Card>

          <Card>
            <WebsitesSection
              origins={origins}
              setOrigins={touched(setOrigins)}
              readOnly={readOnly}
            />
          </Card>

          <InstallCard
            view={view}
            pending={pending}
            install={install}
            onCheck={() =>
              start(async () => setInstall(await checkInstall(popup.id)))
            }
          />

          <ResultsCard view={view} />
        </div>

        <div className="lg:sticky lg:top-[calc(var(--space-12)*2+var(--space-5))]">
          <Card size="small">
            <div className="flex flex-col gap-[var(--space-3)]">
              <div className="flex flex-col gap-[var(--space-1)]">
                <h2 className="type-heading">Preview</h2>
                <p className="type-caption text-[var(--stone)]">
                  Your edits show here at once, before you save. Nothing a
                  preview visitor types is sent.
                </p>
              </div>
              <PreviewFrame
                fit
                document={doc}
                code={content.offer.mode === 'code' ? content.offer.code : null}
                title={`${name} preview`}
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
