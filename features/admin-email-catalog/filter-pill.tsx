import { ChevronDown } from 'lucide-react'
import { cn } from '@/lib/utils'

/**
 * ADM-EMAIL-CATALOG-008: one filter in the email library. The pill is as wide
 * as the chosen value, not the longest option, so the arrow sits beside the
 * words. A filter that is on is lime. Still a native select, so the keyboard
 * and FilterForm's apply-on-change keep working.
 */
export function FilterPill({
  name,
  label,
  all,
  value,
  options
}: {
  name: string
  label: string
  /** The empty option, such as "Any season". */
  all: string
  value: string
  options: readonly { value: string; label: string }[]
}) {
  return (
    <span className="relative inline-flex max-w-full">
      <select
        name={name}
        aria-label={label}
        defaultValue={value}
        className={cn(
          '[field-sizing:content] h-10 max-w-full cursor-pointer appearance-none rounded-[var(--radius-pill)] border pr-9 pl-4 text-[15px]',
          value
            ? 'border-[var(--lime)] bg-[var(--lime)] text-[var(--forest)]'
            : 'border-[var(--line)] bg-[var(--white)] hover:border-[var(--forest)]'
        )}
      >
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <ChevronDown
        size={16}
        aria-hidden
        className="pointer-events-none absolute top-1/2 right-3.5 -translate-y-1/2"
      />
    </span>
  )
}
