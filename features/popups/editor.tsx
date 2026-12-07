'use client'

import type { Route } from 'next'
import { useMemo, useState, useTransition } from 'react'
import { Button, ButtonLink } from '@/components/gros/button'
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
import {
  offerLabel,
  questionLimits,
  sourceWords,
  type PopupContent,
  type Question
} from './content'
import { suggestedQuestions } from './brand-values'
import { Answer, Select, TextArea } from './controls'
import { OfferChooser } from './offer-chooser'
import type { PopupEditorView } from './page-model'
import { PreviewFrame } from './preview-frame'
import {
  colorSlots,
  slotLabels,
  textLimits,
  type ColorSlot,
  type SlotKey,
  type TextSlot
} from './slots'

/**
 * POP-001: the owner's popup editor. Everything GROS filled in from the
 * brand shows where it came from; editing a value marks it as the owner's.
 * The preview re-renders as they type (in the same sandboxed frame the
 * website uses). Save keeps a new revision; Publish sends only the saved
 * revision to the website, and only once offers, list, consent and the
 * allowed websites are in order.
 */

const words: {
  slot: TextSlot
  game?: boolean
  /** Shown when a step comes before the sign-up (a game or questions). */
  prior?: boolean
  long?: boolean
}[] = [
  { slot: 'heading' },
  { slot: 'body', long: true },
  { slot: 'gameHint', game: true },
  { slot: 'nextLabel', game: true },
  { slot: 'signupHeading', prior: true },
  { slot: 'signupBody', prior: true, long: true },
  { slot: 'emailLabel' },
  { slot: 'submitLabel' },
  { slot: 'successHeading' },
  { slot: 'successBody', long: true },
  { slot: 'dismissLabel' },
  { slot: 'teaserLabel' }
]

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

  const setQuestions = (questions: Question[]) =>
    change({ ...content, questions })
  const editQuestion = (i: number, next: Partial<Question>) =>
    setQuestions(
      content.questions.map((q, j) => (j === i ? { ...q, ...next } : q))
    )
  const optionsText = (q: Question) => q.options.join(', ')
  const splitOptions = (text: string) =>
    text
      .split(',')
      .map((o) => o.trim())
      .filter(Boolean)
      .slice(0, questionLimits.options)

  const offerWords =
    content.offer.mode === 'code'
      ? `${content.offer.code} (${offerLabel(content.offer)})`
      : 'no discount, sign-up only'

  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <Card>
        <div className="flex flex-col gap-[var(--space-4)]">
          <p className="type-body">
            <span className="font-semibold">{view.stateWords}</span>
            {' · '}
            {template.title} version {template.version}
            {' · '}
            {view.counts}
          </p>
          {view.template.newer ? (
            <div className="flex flex-wrap items-center gap-[var(--space-3)]">
              <p className="type-body">
                Version {view.template.newer} of this style is available. Your
                popup stays on version {template.version} until you upgrade.
              </p>
              {!readOnly ? (
                <Button
                  kind="outline"
                  size="row"
                  label={`Upgrade to version ${view.template.newer}`}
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
          <Field
            label="Popup name"
            value={name}
            maxLength={80}
            disabled={readOnly}
            onChange={(e) => (setName(e.target.value), setDirty(true))}
          />
          {readOnly ? (
            <p className="type-body text-[var(--stone)]">
              {view.canEdit
                ? 'Archived. Restore it to edit.'
                : 'Only the owner or an admin can change popups.'}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-[var(--space-2)]">
            {!readOnly ? (
              <>
                <Button
                  label={
                    pending ? 'Working…' : dirty ? 'Save changes' : 'Saved'
                  }
                  disabled={pending || !dirty}
                  onClick={save}
                />
                <Button
                  kind="lime"
                  label="Publish"
                  disabled={pending}
                  onClick={publish}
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
                  label="Reset to brand style"
                  disabled={pending}
                  onClick={askReset}
                />
                <Button
                  kind="outline"
                  size="row"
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
          <Answer error={answer.error} message={answer.message} />
          {reset ? (
            <div
              role="dialog"
              aria-label="Reset to brand style"
              className="flex flex-col gap-[var(--space-3)] rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-5)]"
            >
              <p className="type-body-strong">
                {reset.changes.length
                  ? `Reset would replace ${reset.changes.length} value${reset.changes.length === 1 ? '' : 's'} with your current brand data:`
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
                  label="Keep my edits"
                  onClick={() => setReset(null)}
                />
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      {view.attention.length ? (
        <Card label="Needs your attention">
          <h2 className="type-title">Before it can go live</h2>
          <ul className="mt-[var(--space-4)] flex flex-col gap-[var(--space-2)]">
            {view.attention.map((a, i) => (
              <li key={i} className="type-body">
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
          <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
            This list is from your last save.
          </p>
        </Card>
      ) : null}

      <Card>
        <h2 className="type-title">Preview</h2>
        <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
          Your unsaved edits show here at once. Nothing a preview visitor types
          is sent.
        </p>
        <div className="mt-[var(--space-5)]">
          <PreviewFrame
            document={doc}
            code={content.offer.mode === 'code' ? content.offer.code : null}
            title={`${name} preview`}
          />
        </div>
      </Card>

      <Card>
        <h2 className="type-title">Offer</h2>
        <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
          Choose one of your own active discount codes, or no discount. GROS
          never makes up a code.
        </p>
        <OfferChooser
          codes={view.codes}
          maxDiscountPercent={view.maxDiscountPercent}
          value={content.offer}
          onChange={(offer) => change({ ...content, offer })}
          disabled={readOnly}
          settingsHref="/settings"
        />
        <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
          The chosen offer appears on every card, the sign-up and the success
          screen: {offerWords}.
          {content.offer.mode === 'none' &&
          template.compiled.boundSlots.includes('offerValue')
            ? ' The cards show a placeholder in the preview, and the popup cannot be published until you choose an offer.'
            : ''}
        </p>
      </Card>

      <Card>
        <h2 className="type-title">Questions</h2>
        <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
          Ask up to {questionLimits.questions} one-tap questions before the
          sign-up. Each answer is kept with the sign-up and sent to Klaviyo as a
          profile property named after the question, so you can build segments
          and flows on it. Leave this empty for a plain sign-up.
        </p>
        {content.questions.length === 0 ? (
          <div className="mt-[var(--space-4)] flex flex-wrap gap-[var(--space-3)]">
            {!readOnly ? (
              <>
                <Button
                  label="Use the suggested questions"
                  kind="outline"
                  size="row"
                  onClick={() =>
                    setQuestions(suggestedQuestions(view.brandName))
                  }
                />
                <Button
                  label="Write my own question"
                  kind="quiet"
                  size="row"
                  onClick={() =>
                    setQuestions([{ text: '', options: ['', ''] }])
                  }
                />
              </>
            ) : (
              <p className="type-body text-[var(--stone)]">
                This popup asks no questions.
              </p>
            )}
          </div>
        ) : (
          <ol className="mt-[var(--space-4)] flex flex-col gap-[var(--space-4)]">
            {content.questions.map((q, i) => (
              <li
                key={i}
                className="rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)]"
              >
                <div className="grid grid-cols-1 gap-[var(--space-3)] lg:grid-cols-2">
                  <Field
                    label={`Question ${i + 1}`}
                    maxLength={questionLimits.text}
                    value={q.text}
                    disabled={readOnly}
                    onChange={(e) => editQuestion(i, { text: e.target.value })}
                  />
                  <Field
                    label="Answers, separated by commas (2 to 6)"
                    value={optionsText(q)}
                    disabled={readOnly}
                    onChange={(e) =>
                      editQuestion(i, {
                        options: e.target.value
                          .split(',')
                          .map((o) =>
                            o.trimStart().slice(0, questionLimits.option)
                          )
                          .slice(0, questionLimits.options)
                      })
                    }
                    onBlur={(e) =>
                      editQuestion(i, { options: splitOptions(e.target.value) })
                    }
                  />
                </div>
                {!readOnly ? (
                  <div className="mt-[var(--space-3)] flex flex-wrap gap-[var(--space-2)]">
                    <Button
                      label="Remove this question"
                      kind="quiet"
                      size="row"
                      onClick={() =>
                        setQuestions(
                          content.questions.filter((_, j) => j !== i)
                        )
                      }
                    />
                  </div>
                ) : null}
              </li>
            ))}
          </ol>
        )}
        {!readOnly &&
        content.questions.length > 0 &&
        content.questions.length < questionLimits.questions ? (
          <div className="mt-[var(--space-4)]">
            <Button
              label="Add a question"
              kind="outline"
              size="row"
              onClick={() =>
                setQuestions([
                  ...content.questions,
                  { text: '', options: ['', ''] }
                ])
              }
            />
          </div>
        ) : null}
        {content.questions.length > 0 ? (
          <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
            Visitors see one question at a time with a progress bar, can go
            back, and reach the sign-up after the last answer. A question
            without words or with fewer than two answers is left out when you
            save.
          </p>
        ) : null}
      </Card>

      <Card>
        <h2 className="type-title">Words</h2>
        <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          {words
            .filter(
              (w) =>
                (reveal || !w.game) &&
                (reveal || content.questions.length > 0 || !w.prior)
            )
            .map((w) =>
              w.long ? (
                <TextArea
                  key={w.slot}
                  label={slotLabels[w.slot]}
                  hint={source(w.slot)}
                  rows={3}
                  maxLength={textLimits[w.slot]}
                  value={content.values[w.slot]}
                  disabled={readOnly}
                  onChange={(e) => setValue(w.slot, e.target.value)}
                />
              ) : (
                <Field
                  key={w.slot}
                  label={`${slotLabels[w.slot]} · ${source(w.slot)}`}
                  maxLength={textLimits[w.slot]}
                  value={content.values[w.slot]}
                  disabled={readOnly}
                  onChange={(e) => setValue(w.slot, e.target.value)}
                />
              )
            )}
        </div>
      </Card>

      <Card>
        <h2 className="type-title">Look</h2>
        <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-3">
          {colorSlots.map((slot: ColorSlot) => (
            <div key={slot} className="flex items-end gap-[var(--space-3)]">
              <input
                type="color"
                aria-label={`${slotLabels[slot]} picker`}
                value={content.values[slot]}
                disabled={readOnly}
                onChange={(e) => setValue(slot, e.target.value)}
                className="mb-[8px] h-[40px] w-[48px] shrink-0 cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent"
              />
              <Field
                className="flex-1"
                label={`${slotLabels[slot]} · ${source(slot)}`}
                value={content.values[slot]}
                maxLength={7}
                disabled={readOnly}
                onChange={(e) => setValue(slot, e.target.value)}
              />
            </div>
          ))}
          {(['headingFont', 'bodyFont'] as const).map((slot) => (
            <Select
              key={slot}
              label={`${slotLabels[slot]} · ${source(slot)}`}
              value={content.values[slot]}
              disabled={readOnly}
              onChange={(e) => {
                const family = e.target.value
                const faces =
                  view.fonts
                    .find((f) => f.family === family)
                    ?.faces.slice(0, 2) ?? []
                const others = content.fontFaces.filter(
                  (f) => f.family !== family
                )
                change({
                  ...content,
                  values: { ...content.values, [slot]: family },
                  sources: { ...content.sources, [slot]: 'owner' },
                  fontFaces: [...others, ...faces].slice(0, 8)
                })
              }}
            >
              <option value="">The visitor’s system font</option>
              {view.fonts.map((f) => (
                <option key={f.family} value={f.family}>
                  {f.family}
                </option>
              ))}
              {content.values[slot] &&
              !view.fonts.some((f) => f.family === content.values[slot]) ? (
                <option value={content.values[slot]}>
                  {content.values[slot]}
                </option>
              ) : null}
            </Select>
          ))}
        </div>
        <div className="mt-[var(--space-6)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          <div className="flex flex-col gap-[var(--space-3)]">
            <Field
              label={`Logo address · ${source('logo')}`}
              value={content.values.logo}
              placeholder="https://…"
              disabled={readOnly}
              onChange={(e) => setValue('logo', e.target.value)}
            />
            <div className="flex flex-wrap gap-[var(--space-2)]">
              {view.brandLogo && view.brandLogo !== content.values.logo ? (
                <Button
                  kind="outline"
                  size="row"
                  label="Use my brand logo"
                  disabled={readOnly}
                  onClick={() =>
                    change({
                      ...content,
                      values: { ...content.values, logo: view.brandLogo! },
                      sources: { ...content.sources, logo: 'brand_logo' }
                    })
                  }
                />
              ) : null}
              {content.values.logo ? (
                <Button
                  kind="quiet"
                  label="No logo"
                  disabled={readOnly}
                  onClick={() => setValue('logo', '')}
                />
              ) : null}
            </div>
            <p className="type-caption text-[var(--stone)]">
              A logo must be at a public https address. Files kept privately in
              Brand assets cannot be shown on your website.{' '}
              <a className="underline" href="/brand/assets">
                Brand assets
              </a>
            </p>
          </div>
          <div className="flex flex-col gap-[var(--space-3)]">
            <Field
              label={`Photo address · ${source('image')}`}
              value={content.values.image}
              placeholder="https://…"
              disabled={readOnly}
              onChange={(e) => setValue('image', e.target.value)}
            />
            {content.values.image ? (
              <Button
                kind="quiet"
                label="No photo"
                disabled={readOnly}
                onClick={() => setValue('image', '')}
              />
            ) : null}
          </div>
        </div>
        {view.photos.length ? (
          <fieldset className="mt-[var(--space-5)]" disabled={readOnly}>
            <legend className="type-heading">Your photo library</legend>
            <ul className="mt-[var(--space-3)] grid grid-cols-3 gap-[var(--space-3)] md:grid-cols-6">
              {view.photos.map((p) => (
                <li key={p.url}>
                  <button
                    type="button"
                    aria-pressed={content.values.image === p.url}
                    aria-label={`Use photo${p.alt ? `: ${p.alt}` : ''}`}
                    onClick={() =>
                      change({
                        ...content,
                        values: { ...content.values, image: p.url },
                        sources: { ...content.sources, image: 'photo_library' }
                      })
                    }
                    className="block w-full cursor-pointer overflow-hidden rounded-[var(--radius-sm)] outline-offset-2 aria-pressed:outline aria-pressed:outline-3 aria-pressed:outline-[var(--forest)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- the brand's own public photo */}
                    <img
                      src={p.url}
                      alt=""
                      className="aspect-square w-full object-cover"
                      loading="lazy"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </fieldset>
        ) : (
          <p className="type-body mt-[var(--space-4)] text-[var(--stone)]">
            No photos from your website or catalog yet. Paste a photo address
            above, or let GROS read your website from{' '}
            <a className="underline" href="/brand">
              Brand
            </a>
            .
          </p>
        )}
      </Card>

      <Card>
        <h2 className="type-title" id="list">
          Sign-ups
        </h2>
        <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          {view.lists.length ? (
            <Select
              label="Klaviyo list"
              hint={
                view.listsAreSample
                  ? 'These are sample lists while Klaviyo is in sample mode.'
                  : undefined
              }
              value={content.list?.id ?? ''}
              disabled={readOnly}
              onChange={(e) =>
                change({
                  ...content,
                  list: view.lists.find((l) => l.id === e.target.value) ?? null
                })
              }
            >
              <option value="">Choose a list</option>
              {view.lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name} (
                  {l.optIn === 'double'
                    ? 'double opt-in'
                    : l.optIn === 'single'
                      ? 'single opt-in'
                      : 'opt-in unknown'}
                  )
                </option>
              ))}
            </Select>
          ) : (
            <div className="flex flex-col gap-[var(--space-2)]">
              <Field
                label="Klaviyo list ID"
                value={content.list?.id ?? ''}
                disabled={readOnly}
                onChange={(e) =>
                  change({
                    ...content,
                    list: e.target.value.trim()
                      ? {
                          id: e.target.value.trim(),
                          name: e.target.value.trim(),
                          optIn: 'unknown'
                        }
                      : null
                  })
                }
              />
              {view.listsError ? (
                <p className="type-caption text-[var(--stone)]" role="status">
                  Could not read your Klaviyo lists: {view.listsError} Type the
                  list ID instead.
                </p>
              ) : null}
            </div>
          )}
          <p className="type-body self-end text-[var(--stone)]">
            Sign-ups are kept in GROS. While the Klaviyo write lock is on, GROS
            does not add them to Klaviyo, and visitors are told only that their
            sign-up was received.
          </p>
          <TextArea
            label={`${slotLabels.consentText} · ${source('consentText')}`}
            rows={3}
            maxLength={500}
            value={content.values.consentText}
            disabled={readOnly}
            onChange={(e) => setValue('consentText', e.target.value)}
          />
          <div className="flex flex-col gap-[var(--space-4)]" id="privacyUrl">
            <Field
              label="Privacy policy link"
              value={content.values.privacyUrl}
              placeholder="https://… or /policies/privacy-policy"
              disabled={readOnly}
              onChange={(e) => setValue('privacyUrl', e.target.value)}
            />
            <Field
              label={slotLabels.privacyLabel}
              value={content.values.privacyLabel}
              maxLength={40}
              disabled={readOnly}
              onChange={(e) => setValue('privacyLabel', e.target.value)}
            />
          </div>
          <label className="type-body flex items-center gap-[var(--space-3)]">
            <input
              type="checkbox"
              checked={content.sms.enabled}
              disabled={readOnly}
              onChange={(e) =>
                change({ ...content, sms: { enabled: e.target.checked } })
              }
            />
            Also ask for a phone number for text messages (optional, with its
            own consent box)
          </label>
          {content.sms.enabled ? (
            <TextArea
              label={`${slotLabels.smsConsentText} · ${source('smsConsentText')}`}
              rows={3}
              maxLength={500}
              value={content.values.smsConsentText}
              disabled={readOnly}
              onChange={(e) => setValue('smsConsentText', e.target.value)}
            />
          ) : null}
        </div>
      </Card>

      <Card>
        <h2 className="type-title">When it shows</h2>
        <div className="mt-[var(--space-5)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-3">
          <Field
            label="Seconds before it opens"
            type="number"
            min={0}
            max={120}
            value={content.display.delaySeconds}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: {
                  ...content.display,
                  delaySeconds: Number(e.target.value)
                }
              })
            }
          />
          <Select
            label="Devices"
            value={content.display.devices}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: {
                  ...content.display,
                  devices: e.target.value as 'all'
                }
              })
            }
          >
            <option value="all">Phones and computers</option>
            <option value="desktop">Computers only</option>
            <option value="mobile">Phones only</option>
          </Select>
          <label className="type-body flex items-center gap-[var(--space-3)] self-end">
            <input
              type="checkbox"
              checked={content.display.teaser}
              disabled={readOnly}
              onChange={(e) =>
                change({
                  ...content,
                  display: { ...content.display, teaser: e.target.checked }
                })
              }
            />
            Show a small tab to reopen it after it is closed
          </label>
          <Field
            label="Days it stays closed after a visitor closes it"
            type="number"
            min={0}
            max={365}
            value={content.display.dismissDays}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: {
                  ...content.display,
                  dismissDays: Number(e.target.value)
                }
              })
            }
          />
          <Field
            label="Days it stays closed after a sign-up"
            type="number"
            min={1}
            max={3650}
            value={content.display.submitDays}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: {
                  ...content.display,
                  submitDays: Number(e.target.value)
                }
              })
            }
          />
          <span />
          <TextArea
            label="Only on these pages (one per line, * for any)"
            hint="Empty: every page"
            rows={3}
            value={include}
            disabled={readOnly}
            onChange={(e) => (setInclude(e.target.value), setDirty(true))}
          />
          <TextArea
            label="Never on these pages"
            rows={3}
            value={exclude}
            disabled={readOnly}
            onChange={(e) => (setExclude(e.target.value), setDirty(true))}
          />
        </div>
      </Card>

      <Card>
        <h2 className="type-title" id="origins">
          Install on your website
        </h2>
        <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
          Publishing does not put it on your website. Add this code once, before
          the closing &lt;/body&gt; tag of your theme. It holds no private key.
        </p>
        <pre
          className="mt-[var(--space-4)] overflow-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)] text-[13px]"
          aria-label="Install code"
        >
          {`<script async src="${view.embedSrc}" data-gros-popup="${popup.publicId}"></script>`}
        </pre>
        <div className="mt-[var(--space-4)] grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          <TextArea
            label="Websites allowed to show it (one per line)"
            hint="For example https://shop.example.com. http://localhost works for testing."
            rows={3}
            value={origins}
            disabled={readOnly}
            onChange={(e) => (setOrigins(e.target.value), setDirty(true))}
          />
          <div className="flex flex-col gap-[var(--space-3)] self-end">
            <p className="type-body">
              {popup.installedSeenAt
                ? `Seen on ${popup.installedOrigin} since ${new Date(popup.installedSeenAt).toLocaleDateString('en-GB', { dateStyle: 'medium' })}.`
                : 'Not seen on your website yet.'}
            </p>
            <div>
              <Button
                kind="outline"
                size="row"
                label="Check my site"
                aria-describedby="install-check"
                disabled={pending}
                onClick={() =>
                  start(async () => setInstall(await checkInstall(popup.id)))
                }
              />
            </div>
            <p
              id="install-check"
              role="status"
              className={
                install?.error
                  ? 'type-body text-[var(--signal-ink)]'
                  : 'type-body'
              }
            >
              {install === null
                ? ''
                : install.error
                  ? install.error
                  : install.seen
                    ? `Seen on ${install.origin ?? 'your website'} at ${
                        install.at
                          ? new Date(install.at).toLocaleString('en-GB', {
                              dateStyle: 'medium',
                              timeStyle: 'short'
                            })
                          : 'an unknown time'
                      }.`
                    : 'Not seen yet. Open your website in a new tab, wait for the popup, then click again.'}
            </p>
          </div>
        </div>
      </Card>

      <Card>
        <h2 className="type-title">Results</h2>
        {view.stats && (view.stats.views || view.stats.submissions) ? (
          <div className="mt-[var(--space-3)] flex flex-col gap-[var(--space-2)]">
            <p className="type-body">{view.counts}</p>
            <p className="type-caption text-[var(--stone)]">
              Counted from your website: one view per visitor a day, one sign-up
              per email address. {view.stats.held} kept in GROS,{' '}
              {view.stats.requested} sent to Klaviyo
              {view.stats.failed ? `, ${view.stats.failed} failed` : ''}.
            </p>
            {view.answers.length > 0 ? (
              <div className="mt-[var(--space-3)]">
                <h3 className="type-heading">What visitors answered</h3>
                <dl className="mt-[var(--space-2)] flex flex-col gap-[var(--space-3)]">
                  {view.answers.map((a) => (
                    <div key={a.question}>
                      <dt className="type-body-strong">{a.question}</dt>
                      {a.answers.map((x) => (
                        <dd key={x.answer} className="type-body">
                          {x.answer}: {x.count}
                        </dd>
                      ))}
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}
          </div>
        ) : (
          <p className="type-body mt-[var(--space-2)] text-[var(--stone)]">
            No visits recorded yet. Counts start once your website shows the
            published popup.
          </p>
        )}
        <div className="mt-[var(--space-4)]">
          <ButtonLink
            href={'/popups' as Route}
            label="Back to Popups"
            kind="outline"
            size="row"
          />
        </div>
      </Card>
    </div>
  )
}
