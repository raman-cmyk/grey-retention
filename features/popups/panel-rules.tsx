'use client'

import type { DisplayRules } from './content'
import { whenWords } from './details-words'
import { DisplayMode } from './display-mode'
import {
  cleanPages,
  cleanWebsites,
  ownHidden,
  pagesProblem,
  websitesProblem,
  withAlwaysOff
} from './page-address'
import type { PanelProps } from './panel'
import { AreaRow, NumberRow, RowGroup, SelectRow, TickRow } from './panel-rows'
import styles from './panel-rows.module.css'
import { SignupRules } from './signup-rules'
import { TeaserRules } from './teaser-rules'
import { WhoSees } from './who-sees'

/** The website and page addresses, as typed: one per line. */
export type Addresses = { origins: string; include: string; exclude: string }

/**
 * POP-EDIT-001: who sees it, when and where, and where sign-ups go. These
 * are the whole popup's: they work on the draft, never on one visitor's
 * version of it.
 */
export function RulesPanel(
  props: PanelProps & {
    addresses: Addresses
    changeAddresses: (next: Partial<Addresses>) => void
  }
) {
  const { draft, changeDraft, readOnly, addresses, changeAddresses } = props
  const d = draft.display
  const set = (next: Partial<DisplayRules>) =>
    changeDraft({ ...draft, display: { ...d, ...next } })
  const hidden = ownHidden(addresses.exclude)
  return (
    <div className={styles.panel}>
      <RowGroup title="Who sees it" field="display">
        <WhoSees
          rules={d}
          disabled={readOnly}
          onChange={(hideFrom) => set({ hideFrom })}
          className={styles.who}
        />
        <TickRow
          label="Same words for every visitor"
          checked={draft.visitors?.same ?? false}
          disabled={readOnly}
          onChange={(same) => {
            const words = { ...draft.visitors }
            delete words.same
            changeDraft({
              ...draft,
              visitors: same ? { ...words, same } : words
            })
          }}
        />
      </RowGroup>

      <RowGroup
        title="When"
        action={
          <DisplayMode
            content={draft}
            change={changeDraft}
            readOnly={readOnly}
          />
        }
      >
        {d.mode === 'manual' ? (
          <NumberRow
            label="Shows after"
            spoken="Shows after (seconds)"
            unit="seconds"
            value={d.delaySeconds}
            limits={{ min: 0, max: 120 }}
            disabled={readOnly}
            onNumber={(delaySeconds) => set({ delaySeconds })}
          />
        ) : (
          <div className={styles.row}>
            <b>Shows</b>
            <span>{whenWords(draft)}</span>
          </div>
        )}
        <NumberRow
          label="If closed, wait"
          spoken="If closed, wait (days)"
          unit="days"
          value={d.dismissDays}
          limits={{ min: 0, max: 365 }}
          disabled={readOnly}
          onNumber={(dismissDays) => set({ dismissDays })}
        />
        <NumberRow
          label="After sign-up"
          spoken="After sign-up, hide for (days)"
          unit="days hidden"
          value={d.submitDays}
          limits={{ min: 1, max: 3650 }}
          disabled={readOnly}
          onNumber={(submitDays) => set({ submitDays })}
        />
      </RowGroup>

      <RowGroup title="Where">
        <SelectRow
          label="Devices"
          value={d.devices}
          disabled={readOnly}
          onChange={(e) =>
            set({ devices: e.target.value as DisplayRules['devices'] })
          }
        >
          <option value="all">Phones and computers</option>
          <option value="desktop">Computers only</option>
          <option value="mobile">Phones only</option>
        </SelectRow>
        <AreaRow
          label="Show on these pages"
          rows={1}
          placeholder="All pages"
          value={addresses.include}
          disabled={readOnly}
          settle={cleanPages}
          problem={pagesProblem(addresses.include, 'show')}
          onText={(include) => changeAddresses({ include })}
        />
        <AreaRow
          label="Hide on these pages"
          rows={1}
          placeholder="/pages/wholesale"
          value={hidden}
          disabled={readOnly}
          settle={cleanPages}
          problem={pagesProblem(hidden, 'hide')}
          onText={(own) => changeAddresses({ exclude: withAlwaysOff(own) })}
        />
        <div className={styles.row}>
          <b>Always off</b>
          <span>Cart, checkout, account</span>
        </div>
      </RowGroup>

      <TeaserRules {...props} />
      <SignupRules {...props} />

      <RowGroup title="Websites">
        <AreaRow
          label=""
          spoken="Websites allowed to show it (one per line)"
          field="origins"
          rows={1}
          placeholder="https://yourstore.com"
          value={addresses.origins}
          disabled={readOnly}
          settle={cleanWebsites}
          problem={websitesProblem(addresses.origins)}
          onText={(origins) => changeAddresses({ origins })}
        />
      </RowGroup>
    </div>
  )
}
