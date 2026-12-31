'use client'

import { useState } from 'react'
import { AwayLink } from './away-link'
import type { PopupContent } from './content'
import { cleanLink, linkProblem, listIdFrom } from './page-address'
import type { PanelProps } from './panel'
import {
  AreaRow,
  RowGroup,
  RowProblem,
  SelectRow,
  TextRow,
  TickRow
} from './panel-rows'
import rows from './panel-rows.module.css'
import { slotLabels, textLimits } from './slots'

const klaviyoHref = '/settings?section=connections'

type Lists = Pick<
  PanelProps['view'],
  'lists' | 'listsAreSample' | 'listsError' | 'listsPartial'
>

/** The saved list is gone from Klaviyo: only said when every list was read. */
export const listIsGone = (list: PopupContent['list'], view: Lists) =>
  !!list &&
  !view.listsAreSample &&
  !view.listsError &&
  !view.listsPartial &&
  !view.lists.some((l) => l.id === list.id)

/** Where sign-ups go. */
function ListRows({
  list,
  view,
  readOnly,
  onList
}: {
  list: PopupContent['list']
  view: Lists
  readOnly: boolean
  onList: (list: PopupContent['list']) => void
}) {
  const known = view.lists.some((l) => l.id === list?.id)
  // What he types is kept as he types it, right or wrong.
  const [typed, setTyped] = useState<string | null>(null)
  const listed = (id: string) => view.lists.find((l) => l.id === id) ?? null
  if (view.listsAreSample || (view.listsError && !view.lists.length)) {
    // Not an error of his to fix in this popup: said without a red field.
    const connect =
      view.listsAreSample || /not connected/i.test(view.listsError ?? '')
    const link = readOnly ? null : (
      <AwayLink href={klaviyoHref}>
        {connect ? 'Connect Klaviyo' : 'Check Klaviyo'}
      </AwayLink>
    )
    return (
      <div className={rows.row} data-popup-field="list">
        <b>Klaviyo list</b>
        <span>{link ?? list?.name ?? 'Not connected'}</span>
        <RowProblem>{connect ? null : view.listsError}</RowProblem>
      </div>
    )
  }
  return (
    <>
      <SelectRow
        label="Klaviyo list"
        field="list"
        value={list?.id ?? ''}
        disabled={readOnly}
        problem={
          view.listsError ? (
            <>
              {view.listsError}{' '}
              <AwayLink href={klaviyoHref} className="">
                Check Klaviyo
              </AwayLink>
            </>
          ) : listIsGone(list, view) ? (
            'This list is no longer in Klaviyo. Choose another.'
          ) : null
        }
        onChange={(e) => {
          setTyped(null)
          if (e.target.value !== list?.id) onList(listed(e.target.value))
        }}
      >
        <option value="">Choose a list</option>
        {list && !known ? (
          <option value={list.id}>{list.name || list.id}</option>
        ) : null}
        {view.lists.map((l) => (
          <option key={l.id} value={l.id}>
            {l.name}
          </option>
        ))}
      </SelectRow>
      {view.listsPartial ? (
        <TextRow
          label="Or its list ID"
          spoken="Not in this list? Enter its list ID from Klaviyo"
          value={typed ?? (known ? '' : (list?.id ?? ''))}
          disabled={readOnly}
          problem={
            typed?.trim() && !listIdFrom(typed)
              ? 'Copy the list ID from Klaviyo: letters and numbers.'
              : null
          }
          onText={(text) => {
            const id = listIdFrom(text)
            if (id) {
              setTyped(null)
              onList(listed(id) ?? { id, name: id, optIn: 'unknown' })
            } else {
              setTyped(text)
              if (!text.trim() && list && !known) onList(null)
            }
          }}
        />
      ) : null}
    </>
  )
}

/** Where sign-ups go and what visitors agree to. */
export function SignupRules({
  view,
  draft,
  changeDraft,
  setValue,
  source,
  readOnly,
  goToStep
}: PanelProps) {
  const { values } = draft
  const split = view.template.compiled.layout === 'split'
  return (
    <RowGroup title="Sign-ups">
      <ListRows
        list={draft.list}
        view={view}
        readOnly={readOnly}
        onList={(list) => changeDraft({ ...draft, list })}
      />
      <TickRow
        label="Ask for a phone number"
        checked={draft.sms.enabled}
        disabled={readOnly}
        onChange={(enabled) => {
          changeDraft({ ...draft, sms: { ...draft.sms, enabled } })
          goToStep(split && enabled ? 'phone' : 'signup')
        }}
      />
      {draft.sms.enabled ? (
        <AreaRow
          label={slotLabels.smsConsentText}
          field="smsConsentText"
          value={values.smsConsentText}
          maxLength={textLimits.smsConsentText}
          disabled={readOnly}
          source={source('smsConsentText')}
          problem={
            values.smsConsentText.trim()
              ? null
              : 'Add the words visitors agree to.'
          }
          onFocus={() => goToStep(split ? 'phone' : 'signup')}
          onText={(text) => setValue('smsConsentText', text)}
        />
      ) : null}
      <AreaRow
        label={slotLabels.consentText}
        field="consentText"
        value={values.consentText}
        maxLength={textLimits.consentText}
        disabled={readOnly}
        source={source('consentText')}
        problem={
          values.consentText.trim() ? null : 'Add the words visitors agree to.'
        }
        onFocus={() => goToStep('signup')}
        onText={(text) => setValue('consentText', text)}
      />
      <TextRow
        label="Privacy link"
        spoken={slotLabels.privacyUrl}
        field="privacyUrl"
        value={values.privacyUrl}
        maxLength={600}
        placeholder="/policies/privacy-policy"
        disabled={readOnly}
        source={source('privacyUrl')}
        settle={cleanLink}
        problem={linkProblem(values.privacyUrl)}
        onText={(text) => setValue('privacyUrl', text)}
      />
      <TextRow
        label="Link text"
        spoken={slotLabels.privacyLabel}
        field="privacyLabel"
        value={values.privacyLabel}
        maxLength={textLimits.privacyLabel}
        disabled={readOnly}
        source={source('privacyLabel')}
        problem={
          values.privacyUrl && !values.privacyLabel.trim()
            ? 'The link needs words to show.'
            : null
        }
        onFocus={() => goToStep('signup')}
        onText={(text) => setValue('privacyLabel', text)}
      />
    </RowGroup>
  )
}
