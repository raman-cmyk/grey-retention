'use client'

import { useState } from 'react'
import {
  campaignCopyText,
  type CampaignCopyEdit,
  type CampaignCopyField
} from './campaign-contract'

export function CampaignCopyEditor({
  fields,
  saved,
  busy,
  suggest,
  save
}: {
  fields: CampaignCopyField[]
  saved: CampaignCopyEdit[]
  busy: boolean
  suggest: (
    position: number,
    instruction: string
  ) => Promise<{ suggestion: string } | { error: string }>
  save: (copy: CampaignCopyEdit[]) => Promise<boolean>
}) {
  const [position, setPosition] = useState(
    () => fields.find((field) => field.kind === 'Heading')?.position ?? 0
  )
  const [draft, setDraft] = useState<string | null>(null)
  const [instruction, setInstruction] = useState('')
  const [suggesting, setSuggesting] = useState(false)
  const [message, setMessage] = useState('')
  const field = fields[position]
  if (!field) return null
  const stored =
    saved.find((edit) => edit.position === position)?.text ?? field.text
  const text = draft ?? stored
  const checked = campaignCopyText.safeParse(text)
  const disabled = busy || suggesting

  async function requestRewrite() {
    setSuggesting(true)
    setMessage('')
    try {
      const result = await suggest(position, instruction.trim())
      if ('error' in result) setMessage(result.error)
      else {
        setDraft(result.suggestion)
        setMessage('Review the suggested copy before saving.')
      }
    } catch {
      setMessage('The rewrite could not load. You can edit the line directly.')
    } finally {
      setSuggesting(false)
    }
  }

  async function saveLine() {
    if (!field || !checked.success) return
    const copy = saved.filter((edit) => edit.position !== position)
    if (checked.data !== field.text) copy.push({ position, text: checked.data })
    if (await save(copy)) {
      setDraft(null)
      setMessage('')
    }
  }

  return (
    <div className="reference-copy-editor">
      <label>
        Copy to revise
        <select
          value={position}
          disabled={disabled}
          onChange={(event) => {
            setPosition(Number(event.target.value))
            setDraft(null)
            setMessage('')
          }}
        >
          {fields.map((entry) => (
            <option key={entry.position} value={entry.position}>
              {entry.kind} · {entry.text.slice(0, 70)}
            </option>
          ))}
        </select>
      </label>
      <label>
        What should GROS change?
        <input
          placeholder="Make the headline warmer"
          value={instruction}
          maxLength={400}
          disabled={disabled}
          onChange={(event) => setInstruction(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter' || !instruction.trim() || disabled) return
            event.preventDefault()
            void requestRewrite()
          }}
        />
      </label>
      <button
        type="button"
        className="reference-secondary"
        disabled={disabled || !instruction.trim()}
        onClick={() => void requestRewrite()}
      >
        {suggesting ? 'Rewriting…' : 'Suggest a rewrite'}
      </button>
      <label>
        Email copy
        <input
          value={text}
          disabled={disabled}
          maxLength={400}
          onChange={(event) => {
            setDraft(event.target.value)
            setMessage('')
          }}
        />
      </label>
      {message ? <p role="status">{message}</p> : null}
      <button
        type="button"
        className="reference-secondary"
        disabled={disabled || !checked.success || checked.data === stored}
        onClick={() => void saveLine()}
      >
        Save copy
      </button>
    </div>
  )
}
