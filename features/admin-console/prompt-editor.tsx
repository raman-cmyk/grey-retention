'use client'
import { useId, useState } from 'react'

/** Local template preview only: no provider call, customer data or AI charge. */
export function PromptEditor({
  initial,
  context
}: {
  initial: string
  context?: string
}) {
  const id = useId()
  const [text, setText] = useState(initial)
  const [preview, setPreview] = useState(false)
  return (
    <div className="flex flex-col gap-[var(--space-3)]">
      <label htmlFor={id} className="gros-field-label">
        Instructions
      </label>
      <textarea
        id={id}
        name="instructions"
        required
        minLength={20}
        maxLength={40000}
        rows={18}
        value={text}
        onChange={(e) => setText(e.target.value)}
        className="type-body w-full resize-y rounded-[var(--radius-md)] border-2 border-transparent bg-[var(--mist)] px-[var(--space-4)] py-[var(--space-3)] text-[var(--ink)] focus:border-[var(--forest)] focus:outline-none"
      />
      <p className="type-caption text-[var(--stone)]">
        {text.length.toLocaleString('en')} / 40,000 characters. Save and use
        applies to future runs across GROS.
      </p>
      <details onToggle={(event) => setPreview(event.currentTarget.open)}>
        <summary className="type-body-strong cursor-pointer text-[var(--forest)]">
          Preview template
        </summary>
        <p className="type-caption mt-[var(--space-3)] text-[var(--stone)]">
          Local preview; no AI call. Per-run values are added when this prompt
          executes.
        </p>
        {preview && (
          <pre className="type-body mt-[var(--space-3)] max-h-[480px] overflow-auto rounded-[var(--radius-md)] bg-[var(--mist)] p-[var(--space-4)] font-[inherit] whitespace-pre-wrap">
            {text}
            {context ? `\n\n[Runtime context]\n${context}` : ''}
          </pre>
        )}
      </details>
    </div>
  )
}
