'use client'

import { useState } from 'react'
import { Button } from '@/components/gros/button'

export function CopyButton({
  value,
  label,
  kind
}: {
  value: string
  label: string
  kind: 'outline' | 'quiet'
}) {
  const [result, setResult] = useState<'copied' | 'error' | null>(null)

  async function copy() {
    try {
      await navigator.clipboard.writeText(value)
      setResult('copied')
    } catch {
      setResult('error')
    }
  }

  return (
    <div className="shrink-0 text-right">
      <Button
        aria-label={result === 'copied' ? `Copied (${label})` : label}
        kind={kind}
        size="row"
        label={
          result === 'copied' ? 'Copied' : kind === 'quiet' ? 'Copy' : label
        }
        onClick={copy}
      />
      <span
        role="status"
        className={
          result === 'error'
            ? 'block max-w-28 text-xs text-[var(--signal-ink)]'
            : 'sr-only'
        }
      >
        {result === 'error'
          ? 'Select the text and copy it.'
          : result === 'copied'
            ? 'Copied to clipboard.'
            : ''}
      </span>
    </div>
  )
}
