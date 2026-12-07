'use client'

import { Button } from '@/components/gros/button'
import { Select, TextArea } from './controls'
import type { PopupEditorView } from './page-model'
import { colorSlots, slotLabels, textLimits, type TextSlot } from './slots'
import { Disclosure } from './ui-disclosure'
import { SourcedField, type EditorSectionProps } from './ui-field'

/**
 * POP-001: the owner's Words and Look sections, folded by default with one
 * line each saying what is inside and where it came from.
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

export function WordsSection(
  props: EditorSectionProps & { reveal: boolean; hasQuestions: boolean }
) {
  const { content, setValue, source, readOnly, reveal, hasQuestions } = props
  const shown = words.filter(
    (w) => (reveal || !w.game) && (reveal || hasQuestions || !w.prior)
  )
  const edited = shown.filter((w) => content.sources[w.slot] === 'owner')
  const summary = `${shown.length} texts, from the headline to the success screen${
    edited.length
      ? ` · ${edited.length} edited by you`
      : ' · written for your brand'
  }`
  return (
    <Disclosure title="Words" summary={summary}>
      <div className="grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
        {shown.map((w) =>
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
            <SourcedField key={w.slot} slot={w.slot} {...props} />
          )
        )}
      </div>
    </Disclosure>
  )
}

export function LookSection(
  props: EditorSectionProps & {
    fonts: PopupEditorView['fonts']
    photos: PopupEditorView['photos']
    brandLogo: string | null
  }
) {
  const { content, change, setValue, source, readOnly, fonts, photos } = props
  const summary = [
    `Colours: ${source('primary').toLowerCase()}`,
    `fonts: ${source('headingFont').toLowerCase()}`,
    content.values.logo ? 'logo' : 'no logo',
    content.values.image ? 'photo' : 'no photo'
  ].join(' · ')
  return (
    <Disclosure title="Look" summary={summary}>
      <div className="flex flex-col gap-[var(--space-6)]">
        <div className="grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2 xl:grid-cols-3">
          {colorSlots.map((slot) => (
            <div key={slot} className="flex items-start gap-[var(--space-3)]">
              <input
                type="color"
                aria-label={`${slotLabels[slot]} picker`}
                value={content.values[slot]}
                disabled={readOnly}
                onChange={(e) => setValue(slot, e.target.value)}
                className="mt-[30px] h-[44px] w-[44px] shrink-0 cursor-pointer rounded-[var(--radius-sm)] border-0 bg-transparent"
              />
              <div className="flex-1">
                <SourcedField slot={slot} maxLength={7} {...props} />
              </div>
            </div>
          ))}
          {(['headingFont', 'bodyFont'] as const).map((slot) => (
            <Select
              key={slot}
              label={slotLabels[slot]}
              hint={source(slot)}
              value={content.values[slot]}
              disabled={readOnly}
              onChange={(e) => {
                const family = e.target.value
                const faces =
                  fonts.find((f) => f.family === family)?.faces.slice(0, 2) ??
                  []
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
        </div>

        <div className="grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
          <div className="flex flex-col gap-[var(--space-3)]">
            <SourcedField
              slot="logo"
              label="Logo address"
              maxLength={600}
              placeholder="https://…"
              {...props}
            />
            <div className="flex flex-wrap gap-[var(--space-2)]">
              {props.brandLogo && props.brandLogo !== content.values.logo ? (
                <Button
                  kind="outline"
                  size="row"
                  label="Use my brand logo"
                  disabled={readOnly}
                  onClick={() =>
                    change({
                      ...content,
                      values: { ...content.values, logo: props.brandLogo! },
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
              The logo must be at a public https address; a file kept privately
              in Brand assets cannot show on your website.{' '}
              <a className="underline" href="/brand/assets">
                Brand assets
              </a>
            </p>
          </div>
          <div className="flex flex-col gap-[var(--space-3)]">
            <SourcedField
              slot="image"
              label="Photo address"
              maxLength={600}
              placeholder="https://…"
              {...props}
            />
            {content.values.image ? (
              <div>
                <Button
                  kind="quiet"
                  label="No photo"
                  disabled={readOnly}
                  onClick={() => setValue('image', '')}
                />
              </div>
            ) : null}
          </div>
        </div>

        {photos.length ? (
          <fieldset disabled={readOnly}>
            <legend className="gros-field-label">Your photo library</legend>
            <ul className="mt-[var(--space-3)] grid grid-cols-3 gap-[var(--space-3)] md:grid-cols-6">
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
        ) : (
          <p className="type-caption text-[var(--stone)]">
            No photos from your website or catalog yet. Paste a photo address
            above, or let GROS read your website from{' '}
            <a className="underline" href="/brand">
              Brand
            </a>
            .
          </p>
        )}
      </div>
    </Disclosure>
  )
}
