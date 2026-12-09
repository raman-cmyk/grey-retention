'use client'

import { useId, useRef, useState, useSyncExternalStore } from 'react'
import type { FormEvent } from 'react'
import { ArrowUpRight, ChevronDown } from 'lucide-react'
import { Button } from '@/components/gros/button'
import { count } from '@/features/audiences/insights'
import { readBillingCount } from './read-billing-count'
import {
  billingCurrencies,
  estimateSavings,
  monthlySavingsAmount
} from './savings-estimate'

const fieldClass =
  'min-h-11 w-full rounded-lg border border-[var(--line)] bg-[var(--white)] px-3 text-sm text-[var(--ink)] focus-visible:outline-2 focus-visible:outline-[var(--forest)]'

const fields = [
  { name: 'active', label: 'Current active profiles' },
  { name: 'suppress', label: 'Active profiles to suppress' },
  { name: 'monthlySends', label: 'Expected monthly email sends' },
  { name: 'currentPrice', label: 'Current email plan / month', money: true },
  { name: 'lowerPrice', label: 'Lower email plan / month', money: true },
  { name: 'profileLimit', label: 'Lower plan profile limit' },
  { name: 'sendLimit', label: 'Lower plan email send limit' }
] as const

const subscribe = () => () => {}
const clientReady = () => true
const serverReady = () => false

export function SavingsCalculator({ live }: { live: boolean }) {
  const [result, setResult] = useState<ReturnType<
    typeof estimateSavings
  > | null>(null)
  const [reading, setReading] = useState(false)
  const [readStatus, setReadStatus] = useState('')
  const fieldPrefix = useId()
  const interactive = useSyncExternalStore(subscribe, clientReady, serverReady)
  const activeField = useRef<HTMLInputElement>(null)
  const headline =
    result?.kind === 'fits' && result.savingMinor > 0
      ? `${monthlySavingsAmount(result.savingMinor, result.currency)}/mo potential savings`
      : 'Estimate monthly savings'

  function calculate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    // IDs let the local calculator read controls without submitting their values.
    const value = (name: string) => {
      const field = event.currentTarget.elements.namedItem(
        `${fieldPrefix}-${name}`
      )
      return field instanceof HTMLInputElement ||
        field instanceof HTMLSelectElement
        ? field.value.trim()
        : ''
    }
    setResult(
      estimateSavings({
        active: value('active'),
        suppress: value('suppress'),
        currentPrice: value('currentPrice'),
        lowerPrice: value('lowerPrice'),
        profileLimit: value('profileLimit'),
        monthlySends: value('monthlySends'),
        sendLimit: value('sendLimit'),
        currency: value('currency')
      })
    )
  }

  async function fillCount() {
    if (!activeField.current) return
    const before = activeField.current.value
    setReading(true)
    setReadStatus('')
    try {
      const active = await readBillingCount()
      if (active === null) {
        setReadStatus('Enter the active profile count from Klaviyo Billing.')
      } else if (activeField.current?.value === before) {
        activeField.current.value = String(active)
        setResult(null)
        setReadStatus('Active profile count filled from Klaviyo.')
      }
    } catch {
      setReadStatus('Enter the active profile count from Klaviyo Billing.')
    } finally {
      setReading(false)
    }
  }

  return (
    <details className="group w-full border-t border-[var(--line)] pt-1.5">
      <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-[var(--forest)] focus-visible:outline-2 focus-visible:outline-[var(--forest)] [&::-webkit-details-marker]:hidden">
        {headline}
        <ChevronDown
          size={18}
          className="shrink-0 group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <form
        onSubmit={calculate}
        onInput={() => setResult(null)}
        className="pb-2"
      >
        <div className="mb-4 flex flex-wrap items-center justify-between gap-x-4 text-sm text-[var(--stone)]">
          <p>Use the prices and limits for Profiles &amp; Email in Klaviyo.</p>
          <a
            href="https://www.klaviyo.com/settings/billing/overview"
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1 font-semibold text-[var(--forest)] underline"
          >
            Open Klaviyo Billing <ArrowUpRight size={15} aria-hidden />
          </a>
        </div>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {fields.map((field) => (
            <label
              key={field.name}
              className="grid min-w-0 gap-1.5 text-sm font-medium"
            >
              {field.label}
              <input
                ref={field.name === 'active' ? activeField : undefined}
                id={`${fieldPrefix}-${field.name}`}
                disabled={!interactive}
                inputMode={'money' in field ? 'decimal' : 'numeric'}
                maxLength={10}
                required
                className={fieldClass}
              />
            </label>
          ))}
          <label className="grid gap-1.5 text-sm font-medium">
            Billing currency
            <select
              id={`${fieldPrefix}-currency`}
              disabled={!interactive}
              className={fieldClass}
            >
              {billingCurrencies.map((currency) => (
                <option key={currency}>{currency}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            label="Calculate savings"
            size="row"
            disabled={!interactive}
          />
          {live ? (
            <Button
              onClick={fillCount}
              label={
                reading
                  ? 'Reading Klaviyo…'
                  : 'Fill active profiles from Klaviyo'
              }
              kind="outline"
              size="row"
              disabled={!interactive || reading}
            />
          ) : null}
          {readStatus ? (
            <p role="status" className="text-sm text-[var(--stone)]">
              {readStatus}
            </p>
          ) : null}
        </div>
        {result ? (
          <div
            role="status"
            className="mt-4 rounded-xl bg-[var(--mist)] p-4 text-sm text-[var(--ink)]"
          >
            {result.kind === 'invalid' ? (
              <p>{result.message}</p>
            ) : (
              <>
                <p className="text-base font-semibold">
                  {result.kind === 'fits'
                    ? result.savingMinor > 0
                      ? `${monthlySavingsAmount(result.savingMinor, result.currency)}/mo potential savings`
                      : 'This plan would not reduce your monthly bill'
                    : 'This plan would not cover your projected usage'}
                </p>
                <p className="mt-1">
                  {count(result.remaining)} active profiles after cleanup.
                </p>
                {result.kind === 'does_not_fit' ? (
                  <ul className="mt-2 list-inside list-disc">
                    {result.profilesOver > 0 ? (
                      <li>
                        {count(result.profilesOver)} profiles over the lower
                        plan limit.
                      </li>
                    ) : null}
                    {result.sendsOver > 0 ? (
                      <li>
                        {count(result.sendsOver)} monthly sends over the lower
                        plan limit.
                      </li>
                    ) : null}
                  </ul>
                ) : result.savingMinor > 0 ? (
                  <p className="mt-1 text-[var(--stone)]">
                    Based on the figures you entered. Confirm the price and
                    limits in Klaviyo before switching plans.
                  </p>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </form>
    </details>
  )
}
