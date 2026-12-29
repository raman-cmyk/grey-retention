'use client'

import { useState } from 'react'
import { Button } from '@/components/gros/button'

export type UsedRow = {
  key: string
  date: string
  name: string
  kind: string
  credits: string
}

const shownFirst = 10

/** This month's jobs, newest first; the older ones open with a button. */
export function UsedRows({ rows }: { rows: UsedRow[] }) {
  const [all, setAll] = useState(false)
  return (
    <>
      <ul>
        {(all ? rows : rows.slice(0, shownFirst)).map((row) => (
          <li
            key={row.key}
            className="grid min-h-[60px] grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-[var(--space-4)] border-t border-[var(--line)] py-[var(--space-2)]"
          >
            <span className="type-caption text-[var(--stone)]">{row.date}</span>
            <span className="flex min-w-0 flex-col">
              <span className="type-body truncate font-medium" title={row.name}>
                {row.name}
              </span>
              {row.kind ? (
                <span className="type-caption text-[var(--stone)]">
                  {row.kind}
                </span>
              ) : null}
            </span>
            <span className="type-body-strong tabular-nums">{row.credits}</span>
          </li>
        ))}
      </ul>
      {!all && rows.length > shownFirst ? (
        <div className="pt-[var(--space-3)]">
          <Button
            kind="outline"
            size="row"
            label={`Show all ${rows.length}`}
            onClick={() => setAll(true)}
          />
        </div>
      ) : null}
    </>
  )
}
