'use client'

import { useState } from 'react'
import type { TemplateSchema } from './compile'
import { colorSlots, slotLabels, textSlots } from './slots'

/**
 * POP-001: "What the brand can change": one compact table of the colours
 * and class names the check found in the design, each with the brand slot
 * that replaces it (or nothing, so it stays as designed). Everything not
 * listed here stays exactly as uploaded.
 */
export function MappingTable({
  detected,
  schema,
  onColor,
  onText,
  onImage,
  onNext
}: {
  detected: { colors: { literal: string; count: number }[]; classes: string[] }
  schema: TemplateSchema | null
  onColor: (literal: string, slot: string) => void
  onText: (className: string, slot: string) => void
  onImage: (className: string, slot: string) => void
  onNext: (className: string) => void
}) {
  const classes = detected.classes.slice(0, 40)
  const [all, setAll] = useState(false)
  const mapped = new Set(schema?.texts.map((t) => t.className) ?? [])
  const hidden = classes.filter((c) => !mapped.has(c)).length
  const rows = all ? classes : classes.filter((c) => mapped.has(c))
  if (detected.colors.length === 0 && classes.length === 0)
    return (
      <p className="type-body text-[var(--stone)]">
        No colours or class names found: the brand can change nothing in this
        design.
      </p>
    )
  return (
    <table className="w-full border-separate border-spacing-y-[var(--space-2)]">
      <thead>
        <tr className="type-caption text-left text-[var(--stone)]">
          <th scope="col" className="px-[var(--space-3)] font-medium">
            In the design
          </th>
          <th scope="col" className="px-[var(--space-3)] font-medium">
            The brand fills in
          </th>
        </tr>
      </thead>
      <tbody>
        {detected.colors.map((c) => (
          <tr key={c.literal} className="align-middle">
            <th
              scope="row"
              className="type-body px-[var(--space-3)] text-left font-normal"
            >
              <span className="flex items-center gap-[var(--space-3)]">
                <span
                  aria-hidden
                  className="size-[24px] shrink-0 rounded-[var(--radius-pill)] border border-[var(--line)]"
                  style={{ background: c.literal }}
                />
                <span className="font-mono text-[15px]">{c.literal}</span>
                <span className="type-caption text-[var(--stone)]">
                  used {c.count} {c.count === 1 ? 'time' : 'times'}
                </span>
              </span>
            </th>
            <td className="px-[var(--space-3)]">
              <BareSelect
                label={`Brand colour for ${c.literal}`}
                value={
                  schema?.colors.find((m) => m.literal === c.literal)?.slot ??
                  ''
                }
                onChange={(v) => onColor(c.literal, v)}
              >
                <option value="">Stays as designed</option>
                {colorSlots.map((s) => (
                  <option key={s} value={s}>
                    {slotLabels[s]}
                  </option>
                ))}
              </BareSelect>
            </td>
          </tr>
        ))}
        {rows.map((c) => (
          <tr key={c} className="align-middle">
            <th
              scope="row"
              className="px-[var(--space-3)] text-left font-mono text-[15px] font-normal"
            >
              .{c}
            </th>
            <td className="px-[var(--space-3)]">
              <BareSelect
                label={`Brand text for .${c}`}
                value={schema?.texts.find((t) => t.className === c)?.slot ?? ''}
                onChange={(v) => onText(c, v)}
              >
                <option value="">Keeps its own text</option>
                {textSlots.map((s) => (
                  <option key={s} value={s}>
                    {slotLabels[s]}
                  </option>
                ))}
              </BareSelect>
            </td>
          </tr>
        ))}
        {(schema?.images ?? []).map((i) => (
          <tr key={`image-${i.className}`}>
            <th
              scope="row"
              className="px-[var(--space-3)] text-left text-[15px] font-normal"
            >
              .{i.className} picture
            </th>
            <td className="px-[var(--space-3)]">
              <BareSelect
                label={`Brand picture for .${i.className}`}
                value={i.slot}
                onChange={(value) => onImage(i.className, value)}
              >
                <option value="logo">Brand logo</option>
                <option value="image">Brand photo</option>
              </BareSelect>
            </td>
          </tr>
        ))}
        {hidden > 0 && !all ? (
          <tr>
            <td colSpan={2} className="px-[var(--space-3)]">
              <button
                type="button"
                aria-expanded={false}
                onClick={() => setAll(true)}
                className="type-caption cursor-pointer text-[var(--stone)] underline"
              >
                Show the {hidden} other class {hidden === 1 ? 'name' : 'names'}{' '}
                that keep their own text
              </button>
            </td>
          </tr>
        ) : null}
        {classes.length ? (
          <tr className="align-middle">
            <th
              scope="row"
              className="type-body px-[var(--space-3)] text-left font-normal"
            >
              The button after the game
              <span className="type-caption block text-[var(--stone)]">
                GROS gives its own next button this class, so the design’s
                styling applies to it.
              </span>
            </th>
            <td className="px-[var(--space-3)]">
              <BareSelect
                label="Class for the button after the game"
                value={schema?.nextClass ?? ''}
                onChange={onNext}
              >
                <option value="">None</option>
                {detected.classes.map((c) => (
                  <option key={c} value={c}>
                    .{c}
                  </option>
                ))}
              </BareSelect>
            </td>
          </tr>
        ) : null}
      </tbody>
    </table>
  )
}

function BareSelect({
  label,
  value,
  onChange,
  children
}: {
  label: string
  value: string
  onChange: (value: string) => void
  children: React.ReactNode
}) {
  return (
    <select
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="h-[var(--control-sm)] w-full min-w-[180px] rounded-[var(--radius-sm)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-3)] text-[15px] text-[var(--ink)] focus:border-[var(--forest)] focus:outline-none"
    >
      {children}
    </select>
  )
}
