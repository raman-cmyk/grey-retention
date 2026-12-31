'use client'

import Link from 'next/link'
import { useId } from 'react'
import type { PopupContent } from './content'
import { chooseFont, fontChoices } from './look-checks'
import { Colors } from './look-colors'
import { ImageLink, PicturePicker } from './look-picture'
import type { PanelProps } from './panel'
import styles from './panel-look.module.css'

/**
 * POP-EDIT-001: picture, logo, colours and fonts, all in the column. The
 * look is one for every visitor, so it works on the whole popup (`draft`).
 */
export function LookPanel(
  props: PanelProps & {
    dirty: boolean
    /** Moves the popup to a newer version of its style. */
    onUpgrade: () => void
    /** Offers the brand's own colours, fonts and logo again. */
    onReset: () => void
  }
) {
  const { draft, changeDraft, readOnly, view, step } = props
  const { template } = view
  const phone =
    step === 'phone' &&
    template.compiled.layout === 'split' &&
    !!draft.values.image
  const set = (
    slot: keyof PopupContent['values'],
    value: string,
    source: 'owner' | 'brand_logo' = 'owner'
  ) =>
    changeDraft({
      ...draft,
      values: { ...draft.values, [slot]: value },
      sources: { ...draft.sources, [slot]: source }
    })
  return (
    <div className={styles.look}>
      {template.newer && !props.dirty && !readOnly ? (
        <div className={styles.newer}>
          <span>A newer version of this style is out.</span>
          <button type="button" onClick={props.onUpgrade}>
            Use it
          </button>
        </div>
      ) : null}
      <PicturePicker
        key={phone ? 'phone' : 'all'}
        place={phone ? 'phoneImage' : 'image'}
        content={draft}
        view={view}
        disabled={readOnly}
        onChange={changeDraft}
      />
      <Logo
        logo={draft.values.logo}
        brandLogo={view.brandLogo}
        disabled={readOnly}
        onUse={(url) =>
          set('logo', url, url === view.brandLogo ? 'brand_logo' : 'owner')
        }
      />
      <Colors
        content={draft}
        template={template.compiled}
        disabled={readOnly}
        setColor={set}
      />
      <Fonts {...props} />
      {readOnly ? null : (
        <button type="button" className={styles.reset} onClick={props.onReset}>
          Reset to brand style
        </button>
      )}
    </div>
  )
}

function Logo({
  logo,
  brandLogo,
  disabled,
  onUse
}: {
  logo: string
  brandLogo: string | null
  disabled: boolean
  onUse: (url: string) => void
}) {
  return (
    <section className={styles.part} data-popup-field="logo">
      <h3>Logo</h3>
      {logo ? (
        // eslint-disable-next-line @next/next/no-img-element -- the brand's own logo
        <img className={styles.logo} src={logo} alt="Your logo" />
      ) : (
        <p className={styles.quiet}>Your store name shows instead.</p>
      )}
      <ImageLink
        what="logo"
        disabled={disabled}
        onUse={onUse}
        onRemove={logo ? () => onUse('') : undefined}
        removeWords="Remove logo"
      >
        {brandLogo && brandLogo !== logo ? (
          <button type="button" onClick={() => onUse(brandLogo)}>
            Use my logo
          </button>
        ) : !brandLogo && !logo ? (
          <Link href="/brand/look">Add your logo</Link>
        ) : null}
      </ImageLink>
    </section>
  )
}

const fontNames = {
  headingFont: 'Headline font',
  bodyFont: 'Text font'
} as const

function Fonts({ draft, changeDraft, readOnly, view }: PanelProps) {
  const id = useId()
  const choices = fontChoices(view.fonts, view.popup.content)
  // Without a brand font there is nothing to choose.
  if (!choices.length) return null
  return (
    <section className={styles.part} aria-label="Fonts">
      <h3>Fonts</h3>
      <div className={styles.fonts}>
        {(['headingFont', 'bodyFont'] as const).map((slot) => (
          <div key={slot} data-popup-field={slot}>
            <label htmlFor={`${id}-${slot}`}>{fontNames[slot]}</label>
            <select
              id={`${id}-${slot}`}
              value={draft.values[slot]}
              disabled={readOnly}
              onChange={(e) =>
                changeDraft(chooseFont(draft, choices, slot, e.target.value))
              }
            >
              <option value="">System font</option>
              {choices.map((f) => (
                <option key={f.family} value={f.family}>
                  {f.family}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>
    </section>
  )
}
