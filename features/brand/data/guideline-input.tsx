'use client'
import { guidelineLimits, pdfRefusal } from './guidelines'

const controlClass =
  'type-body w-full rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-3)] text-[var(--ink)] focus:border-[var(--forest)] focus:bg-[var(--white)] focus:outline-none'

/**
 * BDI-004: the guidelines PDF picker. A file over 4 MB is refused here, in
 * the browser's own words box, before it is sent: the hosting platform
 * would refuse the request before the server could answer. The server
 * checks the file again.
 */
export function GuidelineInput({ id, help }: { id: string; help: string }) {
  return (
    <div className="flex flex-col gap-[var(--space-2)]">
      <label htmlFor={id} className="gros-field-label text-[var(--ink)]">
        Brand guidelines PDF
      </label>
      <input
        id={id}
        name="file"
        type="file"
        required
        accept="application/pdf,.pdf"
        aria-describedby={`${id}-help`}
        className={controlClass}
        onChange={(event) => {
          const input = event.currentTarget
          const file = input.files?.[0]
          input.setCustomValidity(
            file && file.size > guidelineLimits.bytes
              ? pdfRefusal('too_big')
              : ''
          )
          if (file && file.size > guidelineLimits.bytes) input.reportValidity()
        }}
      />
      <p id={`${id}-help`} className="type-caption text-[var(--stone)]">
        {help}
      </p>
    </div>
  )
}
