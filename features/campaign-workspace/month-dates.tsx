'use client'

import { useRef, useState } from 'react'
import { PlanChoice } from './month-choice'
import { monthDays } from './contracts'

export type KeyDate = { date: string; name: string; on: boolean; own: boolean }

export const format = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('en-US', {
    ...options,
    timeZone: 'UTC'
  })
export const dateLabel = (date: string) =>
  format(date, { weekday: 'short', month: 'short', day: 'numeric' })

/** CAMP-MONTH-001: press a day, name it, done. It never leaves the page. */
export function MonthDates({
  month,
  from,
  dates,
  change,
  day,
  setDay,
  name,
  setName
}: {
  month: string
  /** The first day that can still be planned. */
  from: string
  dates: KeyDate[]
  change: (dates: KeyDate[]) => void
  day: string | null
  setDay: (day: string | null) => void
  name: string
  setName: (name: string) => void
}) {
  const field = useRef<HTMLInputElement>(null)
  const [error, setError] = useState('')
  const days = monthDays(month)
  const said = name.trim()
  function add() {
    if (!day) return
    if (!said) return setError('Give this day a name.')
    change(
      [
        ...dates.filter((d) => !(d.date === day && d.name === said)),
        { date: day, name: said, on: true, own: true }
      ].sort((a, b) => a.date.localeCompare(b.date))
    )
    setName('')
    setDay(null)
    setError('')
  }
  return (
    <>
      <div className="month-calendar" role="group" aria-label="Days">
        {days.slice(0, 7).map(({ date }) => (
          <span key={date} aria-hidden="true">
            {format(date, { weekday: 'narrow' })}
          </span>
        ))}
        {days.map(({ date, current }) => {
          if (!current) return <i key={date} aria-hidden="true" />
          const names = dates.filter((d) => d.date === date && d.on)
          return (
            <button
              key={date}
              type="button"
              disabled={date < from}
              aria-pressed={day === date}
              aria-label={[dateLabel(date), ...names.map((d) => d.name)].join(
                ', '
              )}
              title={names.map((d) => d.name).join(', ') || undefined}
              data-marked={names.length ? true : undefined}
              onClick={() => {
                setDay(date)
                setError('')
                // The field shows with this press.
                requestAnimationFrame(() => field.current?.focus())
              }}
            >
              {Number(date.slice(8))}
            </button>
          )
        })}
      </div>
      {day ? (
        <div className="month-add">
          <span>{format(day, { month: 'short', day: 'numeric' })}</span>
          <input
            ref={field}
            aria-label={'What happens on ' + dateLabel(day)}
            placeholder="What happens that day?"
            maxLength={80}
            value={name}
            onChange={(event) => {
              setName(event.target.value)
              setError('')
            }}
            onKeyDown={(event) => {
              if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
              event.preventDefault()
              add()
            }}
          />
          <button
            type="button"
            aria-label="Add date"
            disabled={!said}
            onClick={add}
          >
            Add
          </button>
        </div>
      ) : (
        <p className="month-hint">Press a day to add your own date</p>
      )}
      {error ? (
        <p role="alert" className="month-error">
          {error}
        </p>
      ) : null}
      {dates.length ? (
        <div className="month-choices">
          {dates.map((d) => (
            <PlanChoice
              key={d.date + d.name}
              label={d.name}
              detail={dateLabel(d.date)}
              on={d.on}
              change={(on) =>
                // Unticking his own day takes it away.
                change(
                  d.own && !on
                    ? dates.filter((x) => x !== d)
                    : dates.map((x) => (x === d ? { ...x, on } : x))
                )
              }
            />
          ))}
        </div>
      ) : null}
    </>
  )
}
