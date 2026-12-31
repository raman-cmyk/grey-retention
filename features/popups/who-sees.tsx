'use client'

import {
  audiences,
  canChooseLeaving,
  shownTo,
  switchAudience,
  type Audience
} from './audience'
import type { DisplayRules } from './content'
import styles from './who-sees.module.css'

/** POP-VISIT-302: who the popup shows to, one tick each; never nobody. */
export function WhoSees({
  rules,
  disabled,
  onChange,
  className = styles.who
}: {
  rules: Pick<DisplayRules, 'hideFrom' | 'devices' | 'mode'>
  disabled: boolean
  onChange: (hideFrom: Audience[] | undefined) => void
  /** The editor draws them as its own rows, under its own title. */
  className?: string
}) {
  const on = audiences.filter((a) => shownTo(rules, a.key))
  const tick = (key: Audience, name: string, last = false) => (
    <label key={key}>
      <input
        type="checkbox"
        checked={shownTo(rules, key)}
        disabled={last}
        onChange={() => onChange(switchAudience(rules.hideFrom, key))}
      />
      {name}
    </label>
  )
  return (
    <fieldset className={className} disabled={disabled}>
      <legend className={className === styles.who ? undefined : 'sr-only'}>
        Who sees it
      </legend>
      {audiences.map((a) =>
        tick(a.key, a.name, on.length === 1 && on[0]!.key === a.key)
      )}
      {canChooseLeaving(rules) ? (
        <div className={className === styles.who ? styles.moment : undefined}>
          {tick('leaving', 'Also when they are about to leave')}
        </div>
      ) : null}
    </fieldset>
  )
}
