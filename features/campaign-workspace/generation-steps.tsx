import { Check } from 'lucide-react'

/** Only server-reported progress is current; no simulated completion or timers. */
export function GenerationSteps({
  status,
  failed = false
}: {
  status: string
  failed?: boolean
}) {
  return (
    <div className="campaign-generation-progress">
      <ul aria-label="Confirmed campaign choices">
        {[
          'Campaign brief confirmed',
          'Audience identified',
          'Design selected'
        ].map((label) => (
          <li key={label}>
            <Check size={14} aria-hidden="true" /> {label}
          </li>
        ))}
      </ul>
      <ol aria-label="Generation steps">
        {[
          'Generating copy',
          'Applying brand assets',
          'Building email',
          'Checking links and content'
        ].map((label) => (
          <li key={label}>{label}</li>
        ))}
      </ol>
      <p role={failed ? 'alert' : 'status'}>
        {failed ? <strong>Failed step: </strong> : null}
        {status}
      </p>
    </div>
  )
}
