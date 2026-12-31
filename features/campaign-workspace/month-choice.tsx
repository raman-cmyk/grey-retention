import { Check } from 'lucide-react'

/** One thing he can tick on "Plan my month". */
export function PlanChoice({
  label,
  detail,
  image,
  on,
  disabled,
  change
}: {
  label: string
  detail?: string
  image?: string
  on: boolean
  disabled?: boolean
  change: (on: boolean) => void
}) {
  return (
    <label className="month-choice">
      <input
        type="checkbox"
        aria-label={detail ? label + ', ' + detail : label}
        checked={on}
        disabled={disabled}
        onChange={(event) => change(event.target.checked)}
      />
      <span className="month-check" aria-hidden="true">
        <Check size={14} strokeWidth={3} />
      </span>
      {image ? (
        // The small catalog photo, as Shopify or Klaviyo serves it.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={image} alt="" width={36} height={36} loading="lazy" />
      ) : null}
      <span>
        {label}
        {detail ? <small>{detail}</small> : null}
      </span>
    </label>
  )
}
