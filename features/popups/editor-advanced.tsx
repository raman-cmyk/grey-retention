'use client'

import { Button } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { upgradeBrandPopup, type ActionAnswer } from './actions'
import { Select, TextArea } from './controls'
import type { PopupEditorView } from './page-model'
import { colorSlots, slotLabels } from './slots'
import { Disclosure } from './ui-disclosure'
import { SourcedField, type EditorSectionProps } from './ui-field'

/**
 * POP-001: everything the owner rarely touches, folded under Advanced:
 * the websites allowed to show the popup, privacy link and consent
 * wording, the reopen tab, how long it stays closed, which pages, the
 * phone number, colours, fonts, logo and picture, and a newer version of
 * the style when there is one.
 */
export function AdvancedSection(
  props: EditorSectionProps & {
    view: PopupEditorView
    open: boolean
    setOpen: (open: boolean) => void
    origins: string
    setOrigins: (v: string) => void
    include: string
    setInclude: (v: string) => void
    exclude: string
    setExclude: (v: string) => void
    revision: number
    dirty: boolean
    pending: boolean
    /** Runs an action and shows its answer in the bar. */
    say: (answer: Promise<ActionAnswer>) => void
  }
) {
  const { content, change, setValue, source, readOnly, view } = props
  const section: EditorSectionProps = {
    content,
    change,
    setValue,
    source,
    readOnly
  }
  const d = content.display
  const setDisplay = (next: Partial<typeof d>) =>
    change({ ...content, display: { ...d, ...next } })
  const { template, fonts, photos } = view
  return (
    <Disclosure
      id="advanced"
      title="Advanced"
      open={props.open}
      onOpenChange={props.setOpen}
    >
      <div className="flex flex-col gap-[var(--space-5)]">
        {template.newer ? (
          <div className="flex flex-wrap items-center justify-between gap-[var(--space-2)]">
            <p className="type-body">
              Version {template.newer} of this style is out.
            </p>
            {!readOnly ? (
              <Button
                kind="outline"
                size="row"
                label={`Upgrade to version ${template.newer}`}
                disabled={props.pending || props.dirty}
                onClick={() =>
                  props.say(
                    upgradeBrandPopup({
                      id: view.popup.id,
                      expected: props.revision
                    })
                  )
                }
              />
            ) : null}
          </div>
        ) : null}

        <TextArea
          label="Websites allowed to show it (one per line)"
          rows={2}
          placeholder="https://shop.example.com"
          value={props.origins}
          disabled={readOnly}
          onChange={(e) => props.setOrigins(e.target.value)}
        />
        <SourcedField
          {...section}
          slot="privacyUrl"
          maxLength={600}
          placeholder="https://… or /policies/privacy-policy"
        />
        <SourcedField {...section} slot="privacyLabel" />
        <TextArea
          label={slotLabels.consentText}
          rows={3}
          maxLength={500}
          value={content.values.consentText}
          disabled={readOnly}
          srHint={source('consentText')}
          onChange={(e) => setValue('consentText', e.target.value)}
        />
        <label className="type-body flex items-center gap-[var(--space-3)]">
          <input
            type="checkbox"
            checked={content.sms.enabled}
            disabled={readOnly}
            onChange={(e) =>
              change({ ...content, sms: { enabled: e.target.checked } })
            }
          />
          Also ask for a phone number
        </label>
        {content.sms.enabled ? (
          <TextArea
            label={slotLabels.smsConsentText}
            rows={3}
            maxLength={500}
            value={content.values.smsConsentText}
            disabled={readOnly}
            srHint={source('smsConsentText')}
            onChange={(e) => setValue('smsConsentText', e.target.value)}
          />
        ) : null}

        <label className="type-body flex items-center gap-[var(--space-3)]">
          <input
            type="checkbox"
            checked={d.teaser}
            disabled={readOnly}
            onChange={(e) => setDisplay({ teaser: e.target.checked })}
          />
          Show a small tab to reopen it
        </label>
        {d.teaser ? <SourcedField {...section} slot="teaserLabel" /> : null}
        <div className="grid grid-cols-2 gap-[var(--space-3)]">
          <Field
            label="Days closed after a close"
            type="number"
            min={0}
            max={365}
            value={d.dismissDays}
            disabled={readOnly}
            onChange={(e) =>
              setDisplay({ dismissDays: Number(e.target.value) })
            }
          />
          <Field
            label="Days closed after a sign-up"
            type="number"
            min={1}
            max={3650}
            value={d.submitDays}
            disabled={readOnly}
            onChange={(e) => setDisplay({ submitDays: Number(e.target.value) })}
          />
        </div>
        <TextArea
          label="Only on these pages (one per line, * for any)"
          rows={2}
          value={props.include}
          disabled={readOnly}
          onChange={(e) => props.setInclude(e.target.value)}
        />
        <TextArea
          label="Never on these pages"
          rows={2}
          value={props.exclude}
          disabled={readOnly}
          onChange={(e) => props.setExclude(e.target.value)}
        />

        <div className="flex flex-col gap-[var(--space-2)]">
          <p className="gros-field-label text-[var(--ink)]">Colours</p>
          <div className="flex flex-wrap gap-[var(--space-3)]">
            {colorSlots.map((slot) => (
              <label
                key={slot}
                className="type-caption flex min-w-[44px] flex-col items-center gap-[var(--space-1)] text-center text-[var(--stone)]"
              >
                <input
                  type="color"
                  aria-label={slotLabels[slot]}
                  value={content.values[slot]}
                  disabled={readOnly}
                  onChange={(e) => setValue(slot, e.target.value)}
                  className="h-[44px] w-[44px] cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent"
                />
                {shortColor[slot]}
              </label>
            ))}
          </div>
        </div>
        {(['headingFont', 'bodyFont'] as const).map((slot) => (
          <Select
            key={slot}
            label={slotLabels[slot]}
            value={content.values[slot]}
            disabled={readOnly}
            onChange={(e) => {
              const family = e.target.value
              const faces =
                fonts.find((f) => f.family === family)?.faces.slice(0, 2) ?? []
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
            {fonts.map((f) => (
              <option key={f.family} value={f.family}>
                {f.family}
              </option>
            ))}
            {content.values[slot] &&
            !fonts.some((f) => f.family === content.values[slot]) ? (
              <option value={content.values[slot]}>
                {content.values[slot]}
              </option>
            ) : null}
          </Select>
        ))}

        <SourcedField
          slot="logo"
          label="Logo address"
          maxLength={600}
          placeholder="https://…"
          {...section}
        />
        {!readOnly &&
        view.brandLogo &&
        view.brandLogo !== content.values.logo ? (
          <div>
            <Button
              kind="quiet"
              label="Use my brand logo"
              onClick={() =>
                change({
                  ...content,
                  values: { ...content.values, logo: view.brandLogo! },
                  sources: { ...content.sources, logo: 'brand_logo' }
                })
              }
            />
          </div>
        ) : null}
        <SourcedField
          slot="image"
          label="Picture address"
          maxLength={600}
          placeholder="https://…"
          {...section}
        />
        {photos.length ? (
          <fieldset disabled={readOnly}>
            <legend className="gros-field-label">Your photos</legend>
            <ul className="mt-[var(--space-2)] grid grid-cols-4 gap-[var(--space-2)]">
              {photos.map((p) => (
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
        ) : null}
      </div>
    </Disclosure>
  )
}

/** One word under each colour swatch. */
const shortColor: Record<(typeof colorSlots)[number], string> = {
  primary: 'Main',
  onPrimary: 'On main',
  surface: 'Background',
  text: 'Text',
  muted: 'Muted'
}
