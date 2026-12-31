'use client'

import { useState } from 'react'

/** Copies text; says so, or says to copy it by hand. */
export function CopyButton({
  text,
  label,
  copied = 'Copied',
  className
}: {
  text: string
  label: string
  copied?: string
  className?: string
}) {
  const [done, setDone] = useState<'copied' | 'failed' | null>(null)
  return (
    <button
      type="button"
      className={className}
      disabled={!text}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text)
          setDone('copied')
        } catch {
          setDone('failed')
        }
      }}
    >
      <span role="status">
        {done === 'copied'
          ? copied
          : done === 'failed'
            ? 'Select and copy it'
            : label}
      </span>
    </button>
  )
}
