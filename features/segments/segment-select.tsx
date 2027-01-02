'use client'
import type { AudienceProposal } from './audience-proposal'
import type { ReactNode } from 'react'
import { SegmentMaker } from './segment-maker'
import styles from './segment-maker.module.css'
import type { MadeSegment } from './service'

/** "Who": the segments to choose from, and the AI icon that makes one. */
export function SegmentSelect({
  label,
  segments,
  value,
  empty,
  start,
  required,
  disabled,
  className,
  choose,
  onMade,
  children,
  propose = false
}: {
  propose?: boolean
  label: string
  segments: readonly MadeSegment[]
  value: string
  /** The words of the empty choice. */
  empty: string
  start?: string
  required?: boolean
  disabled?: boolean
  className?: string
  choose: (id: string, proposal?: AudienceProposal) => void
  /** Puts the new segment in the window's list; it is chosen right after. */
  onMade: (segment: MadeSegment) => void
  /** Choices shown before the segments. */
  children?: ReactNode
}) {
  return (
    <div className={styles.field}>
      <select
        aria-label={label}
        className={className}
        required={required}
        disabled={disabled}
        value={value}
        onChange={(event) => choose(event.target.value)}
      >
        <option value="">{empty}</option>
        {children}
        {segments.map(({ id, label: name }) => (
          <option key={id} value={id}>
            {name}
          </option>
        ))}
      </select>
      <SegmentMaker
        propose={propose}
        start={start}
        disabled={disabled}
        onMade={(segment) => {
          onMade(segment)
          choose(segment.id, segment.proposal)
        }}
      />
    </div>
  )
}
