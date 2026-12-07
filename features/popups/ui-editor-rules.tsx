'use client'

import { Field } from '@/components/gros/input'
import { Select, TextArea } from './controls'
import { Disclosure } from './ui-disclosure'
import type { EditorSectionProps } from './ui-field'

/**
 * POP-001: when the popup shows (folded by default, one line says the
 * rules) and the websites allowed to show it.
 */

const deviceWords = {
  all: 'Phones and computers',
  desktop: 'Computers only',
  mobile: 'Phones only'
} as const

export function DisplaySection({
  content,
  change,
  readOnly,
  include,
  exclude,
  setInclude,
  setExclude
}: Pick<EditorSectionProps, 'content' | 'change' | 'readOnly'> & {
  include: string
  exclude: string
  setInclude: (v: string) => void
  setExclude: (v: string) => void
}) {
  const d = content.display
  const summary = `${d.delaySeconds === 0 ? 'At once' : `After ${d.delaySeconds} seconds`} · ${deviceWords[d.devices].toLowerCase()} · stays closed ${d.dismissDays} days after a close${d.teaser ? ' · small tab to reopen' : ''}`
  const setDisplay = (next: Partial<typeof d>) =>
    change({ ...content, display: { ...d, ...next } })
  return (
    <Disclosure title="When it shows" summary={summary}>
      <div className="grid grid-cols-1 gap-[var(--space-4)] lg:grid-cols-2">
        <Field
          label="Seconds before it opens"
          type="number"
          min={0}
          max={120}
          value={d.delaySeconds}
          disabled={readOnly}
          onChange={(e) => setDisplay({ delaySeconds: Number(e.target.value) })}
        />
        <Select
          label="Devices"
          value={d.devices}
          disabled={readOnly}
          onChange={(e) =>
            setDisplay({ devices: e.target.value as typeof d.devices })
          }
        >
          {(Object.keys(deviceWords) as (keyof typeof deviceWords)[]).map(
            (k) => (
              <option key={k} value={k}>
                {deviceWords[k]}
              </option>
            )
          )}
        </Select>
        <Field
          label="Days it stays closed after a visitor closes it"
          type="number"
          min={0}
          max={365}
          value={d.dismissDays}
          disabled={readOnly}
          onChange={(e) => setDisplay({ dismissDays: Number(e.target.value) })}
        />
        <Field
          label="Days it stays closed after a sign-up"
          type="number"
          min={1}
          max={3650}
          value={d.submitDays}
          disabled={readOnly}
          onChange={(e) => setDisplay({ submitDays: Number(e.target.value) })}
        />
        <label className="type-body flex items-center gap-[var(--space-3)] lg:col-span-2">
          <input
            type="checkbox"
            checked={d.teaser}
            disabled={readOnly}
            onChange={(e) => setDisplay({ teaser: e.target.checked })}
          />
          Show a small tab to reopen it after it is closed
        </label>
        <TextArea
          label="Only on these pages (one per line, * for any)"
          hint="Empty: every page"
          rows={3}
          value={include}
          disabled={readOnly}
          onChange={(e) => setInclude(e.target.value)}
        />
        <TextArea
          label="Never on these pages"
          rows={3}
          value={exclude}
          disabled={readOnly}
          onChange={(e) => setExclude(e.target.value)}
        />
      </div>
    </Disclosure>
  )
}

export function WebsitesSection({
  origins,
  setOrigins,
  readOnly
}: {
  origins: string
  setOrigins: (v: string) => void
  readOnly: boolean
}) {
  return (
    <div className="flex flex-col gap-[var(--space-4)]" id="origins">
      <h2 className="type-heading">Websites</h2>
      <TextArea
        label="Websites allowed to show it (one per line)"
        hint="For example https://shop.example.com. Only these websites can show the popup; http://localhost works for testing."
        rows={3}
        value={origins}
        disabled={readOnly}
        onChange={(e) => setOrigins(e.target.value)}
      />
    </div>
  )
}
