'use client'

import {
  offerCode,
  popupPresentationCopy,
  splitPresentationCopy,
  showsSuccessCode,
  type PopupContent
} from './content'
import { DisplayMode } from './display-mode'
import { WhoSees } from './who-sees'
import { Field } from '@/components/gros/input'
import { TextArea, Select } from './controls'
import { SourcedField, type EditorSectionProps } from './ui-field'
import { Questions } from './editor-fields'
import { OfferChooser } from './offer-chooser'
import { changeOffer } from './offer-pick'
import { AdvancedSection } from './editor-advanced'
import type { PopupEditorView } from './page-model'
import type { ActionAnswer } from './actions'
import styles from './editor.module.css'

/** The owner's rule: the code is sent by email unless he chooses to show it. */
export function CodeDelivery({
  content,
  change,
  readOnly
}: EditorSectionProps) {
  if (!offerCode(content.offer)) return null
  return (
    <Select
      label="How visitors get the code"
      data-popup-field="codeDelivery"
      value={showsSuccessCode(content) ? 'screen' : 'email'}
      disabled={readOnly}
      onChange={(e) =>
        change({
          ...content,
          success: { showCode: e.target.value === 'screen' }
        })
      }
    >
      <option value="email">Sent by email</option>
      <option value="screen">Shown on screen after sign-up</option>
    </Select>
  )
}

export function TeaserSettings(props: EditorSectionProps) {
  const { content, change, readOnly } = props
  const d = content.display
  const set = (next: Partial<typeof d>) =>
    change({ ...content, display: { ...d, ...next } })
  return (
    <div className={styles.settings}>
      <Select
        label="Teaser"
        value={d.teaser ? (d.teaserTiming ?? 'after') : 'none'}
        disabled={readOnly}
        onChange={(e) => {
          const value = e.target.value
          set(
            value === 'none'
              ? { teaser: false }
              : {
                  teaser: true,
                  teaserTiming: value as NonNullable<typeof d.teaserTiming>
                }
          )
        }}
      >
        <option value="none">No teaser</option>
        <option value="after">After the popup is closed</option>
        <option value="before">Before the popup opens</option>
        <option value="before_and_after">
          Before opening and after closing
        </option>
      </Select>
      {!d.teaser ? (
        <p className={styles.hint}>
          The popup opens on schedule. Closing it leaves no floating tab.
        </p>
      ) : (
        <>
          <SourcedField {...props} slot="teaserLabel" label="Teaser text" />
          <Select
            label="Teaser position"
            value={d.teaserPosition ?? 'bottom_left'}
            disabled={readOnly || !d.teaser}
            onChange={(e) =>
              set({ teaserPosition: e.target.value as typeof d.teaserPosition })
            }
          >
            <option value="bottom_left">Bottom left</option>
            <option value="bottom_right">Bottom right</option>
          </Select>
          <Select
            label="Teaser shape"
            value={d.teaserShape ?? 'pill'}
            disabled={readOnly || !d.teaser}
            onChange={(e) =>
              set({ teaserShape: e.target.value as typeof d.teaserShape })
            }
          >
            <option value="pill">Pill</option>
            <option value="rectangle">Rectangle</option>
          </Select>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={d.teaserClose ?? false}
              disabled={readOnly || !d.teaser}
              onChange={(e) => set({ teaserClose: e.target.checked })}
            />
            Allow visitors to dismiss the teaser
          </label>
        </>
      )}
    </div>
  )
}

export function StepSettings(
  props: EditorSectionProps & {
    step: string
    view: PopupEditorView
    name: string
    setName: (name: string) => void
  }
) {
  const split = props.view.template.compiled.layout === 'split'
  const presentation = split
    ? splitPresentationCopy(props.content, props.view.brandName)
    : popupPresentationCopy(props.content)
  if (props.step === 'teaser') return <TeaserSettings {...props} />
  if (props.step === 'success')
    return (
      <div className={styles.settings}>
        <CodeDelivery {...props} />
        <SourcedField
          {...props}
          slot="successHeading"
          displayValue={presentation.successHeading}
        />
        <SourcedField
          {...props}
          slot="successBody"
          displayValue={presentation.successBody}
        />
        <SourcedField {...props} slot="dismissLabel" />
      </div>
    )
  if (props.step === 'ask')
    return (
      <div className={styles.settings}>
        <SourcedField {...props} slot="heading" />
        <SourcedField {...props} slot="body" />
        <Questions {...props} brandName={props.view.brandName} />
        <SourcedField {...props} slot="askHint" />
      </div>
    )
  // POP-SPLIT-001: the phone number has a page of its own.
  const sms = (
    <>
      <label className={styles.check}>
        <input
          type="checkbox"
          checked={props.content.sms.enabled}
          disabled={props.readOnly}
          onChange={(e) =>
            props.change({
              ...props.content,
              sms: { enabled: e.target.checked }
            })
          }
        />
        Also collect phone numbers
      </label>
      {props.content.sms.enabled ? (
        <SourcedField {...props} slot="smsConsentText" />
      ) : null}
    </>
  )
  if (props.step === 'phone')
    return (
      <div className={styles.settings}>
        <p className={styles.hint}>
          The email is already saved when this page opens. Skipping it loses
          nothing.
        </p>
        {sms}
      </div>
    )
  const offer = (
    <OfferChooser
      codes={props.view.codes}
      offers={props.view.offers}
      newVisitor={props.view.newVisitor}
      value={props.content.offer}
      onChange={(next) =>
        props.change(changeOffer(props.content, next, props.view))
      }
      disabled={props.readOnly}
    />
  )
  if (props.step === 'won')
    return (
      <div className={styles.settings}>
        <p className={styles.hint}>
          This page shows what the shopper won: your offer.
        </p>
        {offer}
      </div>
    )
  const hasPrior =
    split ||
    props.view.template.compiled.interaction.kind === 'reveal' ||
    props.content.questions.length > 0
  return (
    <div className={styles.settings}>
      <SourcedField
        {...props}
        slot={props.step === 'signup' && hasPrior ? 'signupHeading' : 'heading'}
        displayValue={
          props.step === 'signup' && hasPrior
            ? presentation.signupHeading
            : undefined
        }
      />
      <SourcedField
        {...props}
        slot={props.step === 'signup' && hasPrior ? 'signupBody' : 'body'}
        displayValue={
          props.step === 'signup' && hasPrior
            ? presentation.signupBody
            : undefined
        }
      />
      {offer}
      {props.step === 'game' || props.step === 'hook' ? (
        <>
          {split ? null : <SourcedField {...props} slot="gameHint" />}
          <SourcedField {...props} slot="nextLabel" />
          {split ? <SourcedField {...props} slot="dismissLabel" /> : null}
        </>
      ) : (
        <>
          <SourcedField {...props} slot="emailLabel" />
          <SourcedField {...props} slot="submitLabel" />
          <Select
            label="Klaviyo list"
            data-popup-field="list"
            value={props.content.list?.id ?? ''}
            disabled={props.readOnly || props.view.listsAreSample}
            onChange={(e) =>
              props.change({
                ...props.content,
                list:
                  props.view.lists.find((list) => list.id === e.target.value) ??
                  null
              })
            }
          >
            <option value="">Choose a list</option>
            {!props.view.listsAreSample
              ? props.view.lists.map((list) => (
                  <option key={list.id} value={list.id}>
                    {list.name}
                  </option>
                ))
              : null}
          </Select>
          {props.view.listsPartial ? (
            <Field
              label="Not in this list? Enter its list ID from Klaviyo"
              value={
                props.view.lists.some((l) => l.id === props.content.list?.id)
                  ? ''
                  : (props.content.list?.id ?? '')
              }
              disabled={props.readOnly}
              onChange={(e) => {
                const id = e.target.value.trim()
                props.change({
                  ...props.content,
                  list: id
                    ? (props.view.lists.find((l) => l.id === id) ?? {
                        id,
                        name: id,
                        optIn: 'unknown'
                      })
                    : null
                })
              }}
            />
          ) : null}
          {!props.view.listsAreSample && props.view.listsError ? (
            <p className={styles.hint}>
              {props.view.listsError}{' '}
              <a href="/settings?section=connections">Check Klaviyo</a>
            </p>
          ) : null}
          {props.view.listsAreSample ? (
            <p className={styles.hint}>
              <a href="/settings?section=connections">Connect Klaviyo</a> to
              load your sign-up lists.
            </p>
          ) : null}
          <SourcedField {...props} slot="consentText" />
          <SourcedField {...props} slot="privacyUrl" />
          {sms}
          <Questions {...props} brandName={props.view.brandName} />
        </>
      )}
    </div>
  )
}

export function DisplaySettings(
  props: EditorSectionProps & {
    view: PopupEditorView
    currentContent: PopupContent
    advancedOpen: boolean
    setAdvancedOpen: (value: boolean) => void
    origins: string
    setOrigins: (v: string) => void
    include: string
    setInclude: (v: string) => void
    exclude: string
    setExclude: (v: string) => void
    revision: number
    dirty: boolean
    pending: boolean
    say: (a: Promise<ActionAnswer>) => void
  }
) {
  const { content, change, readOnly } = props
  const d = content.display
  return (
    <div className={styles.settings}>
      <h3>Display</h3>
      <DisplayMode
        content={props.currentContent}
        change={change}
        readOnly={readOnly}
      />
      <WhoSees
        rules={d}
        disabled={readOnly}
        onChange={(hideFrom) =>
          change({ ...content, display: { ...d, hideFrom } })
        }
      />
      <TeaserSettings {...props} />
      <CodeDelivery {...props} />
      {(d.mode ?? 'ai') === 'manual' ? (
        <div className={styles.fieldGroup}>
          <h4>Timing & frequency</h4>
          <Field
            label="Shows after (seconds)"
            type="number"
            min={0}
            max={120}
            value={d.delaySeconds}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: { ...d, delaySeconds: Number(e.target.value) }
              })
            }
          />
          <Field
            label="Wait after closing (days)"
            type="number"
            min={0}
            max={365}
            value={d.dismissDays}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: { ...d, dismissDays: Number(e.target.value) }
              })
            }
          />
          <Field
            label="Hide after signup (days)"
            type="number"
            min={1}
            max={3650}
            value={d.submitDays}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: { ...d, submitDays: Number(e.target.value) }
              })
            }
          />
        </div>
      ) : null}
      {(d.mode ?? 'ai') === 'manual' ? (
        <div className={styles.fieldGroup}>
          <h4>Audience & pages</h4>
          <Select
            label="Devices"
            value={d.devices}
            disabled={readOnly}
            onChange={(e) =>
              change({
                ...content,
                display: { ...d, devices: e.target.value as typeof d.devices }
              })
            }
          >
            <option value="all">Desktop and mobile</option>
            <option value="desktop">Desktop only</option>
            <option value="mobile">Mobile only</option>
          </Select>
          <TextArea
            label="Show on these pages"
            rows={2}
            placeholder="All pages"
            value={props.include}
            disabled={readOnly}
            onChange={(e) => props.setInclude(e.target.value)}
          />
          <TextArea
            label="Hide on these pages"
            rows={2}
            value={props.exclude}
            disabled={readOnly}
            onChange={(e) => props.setExclude(e.target.value)}
          />
        </div>
      ) : (
        <dl className={styles.ruleSummary}>
          <div>
            <dt>Opens after</dt>
            <dd>{d.delaySeconds} seconds</dd>
          </div>
          <div>
            <dt>After closing</dt>
            <dd>{d.dismissDays ? `Wait ${d.dismissDays} days` : 'No wait'}</dd>
          </div>
          <div>
            <dt>After signup</dt>
            <dd>Hide for {d.submitDays} days</dd>
          </div>
        </dl>
      )}
      <AdvancedSection
        {...props}
        part="setup"
        open={props.advancedOpen}
        setOpen={props.setAdvancedOpen}
      />
    </div>
  )
}
