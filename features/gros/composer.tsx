'use client'
import { useRef, useState } from 'react'
import {
  ArrowUp,
  FileText,
  Image as ImageIcon,
  Paperclip,
  X
} from 'lucide-react'
import { attachmentAccept } from './files'

export type QueuedChatFile = {
  local: string
  name: string
  bytes: number
  mediaType: string
  id?: string
  uploading: boolean
  error?: string
  file: File
}
export function Composer({
  question,
  onQuestion,
  onSend,
  working,
  files,
  onFiles,
  onRemove,
  onRetry,
  compact = false,
  revision = false
}: {
  question: string
  onQuestion: (text: string) => void
  onSend: () => void
  working: boolean
  files: readonly QueuedChatFile[]
  onFiles: (files: File[]) => void
  onRemove: (local: string) => void
  onRetry: (local: string) => void
  compact?: boolean
  revision?: boolean
}) {
  const input = useRef<HTMLTextAreaElement>(null),
    picker = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const ready =
    !working &&
    !files.some((f) => f.uploading || f.error) &&
    !!(question.trim() || files.length)
  return (
    <form
      aria-label="Message GROS"
      onSubmit={(e) => {
        e.preventDefault()
        if (ready) onSend()
      }}
      onDragOver={(e) => {
        e.preventDefault()
        if (!working) setDragging(true)
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null))
          setDragging(false)
      }}
      onDrop={(e) => {
        e.preventDefault()
        setDragging(false)
        if (!working) onFiles(Array.from(e.dataTransfer.files))
      }}
      className={
        compact
          ? 'campaign-compact-composer campaign-modal-footer'
          : `rounded-[18px] border-2 bg-white px-4 pt-3 pb-3 ${dragging ? 'border-[var(--forest)] bg-[var(--mist)]' : 'border-[var(--stone)]'} focus-within:border-[var(--forest)]`
      }
    >
      {files.length ? (
        <ul aria-label="Attached files" className="mb-3 flex flex-wrap gap-2">
          {files.map((file) => (
            <li
              key={file.local}
              className="flex max-w-full items-center gap-2 rounded-lg bg-[var(--mist)] px-3 py-2 text-sm text-[var(--ink)]"
            >
              {file.mediaType.startsWith('image/') ? (
                <ImageIcon size={17} aria-hidden />
              ) : (
                <FileText size={17} aria-hidden />
              )}
              <span className="min-w-0 truncate" title={file.name}>
                {file.name}
              </span>
              {file.uploading ? (
                <span role="status" className="text-xs">
                  Uploading…
                </span>
              ) : null}
              {file.error ? (
                <button
                  type="button"
                  onClick={() => onRetry(file.local)}
                  className="font-semibold underline"
                  disabled={working}
                >
                  Retry
                </button>
              ) : null}
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                onClick={() => onRemove(file.local)}
                disabled={working}
                className="shrink-0 rounded p-1 hover:bg-[var(--lime-soft)]"
              >
                <X size={15} aria-hidden />
              </button>
              {file.error ? (
                <span role="alert" className="sr-only">
                  {file.error}
                </span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <label htmlFor="gros-message" className="sr-only">
        {revision
          ? 'What would you like to change?'
          : compact
            ? 'What do you want to send?'
            : 'Your question'}
      </label>
      <textarea
        ref={input}
        id="gros-message"
        name="question"
        placeholder={
          revision
            ? 'Tell GROS what to change…'
            : compact
              ? 'Tell GROS what you want to send…'
              : 'Ask GROS…'
        }
        value={question}
        maxLength={5000}
        rows={compact ? 1 : 2}
        disabled={working}
        onChange={(e) => {
          onQuestion(e.target.value)
          e.target.style.height = 'auto'
          e.target.style.height = `${Math.min(e.target.scrollHeight, 200)}px`
        }}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            onFiles(Array.from(e.clipboardData.files))
          }
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault()
            if (ready) onSend()
          }
        }}
        className="block min-h-[72px] w-full resize-none bg-transparent px-1 py-2 text-base leading-7 text-[var(--ink)] outline-none placeholder:text-[var(--stone)] disabled:opacity-70"
      />
      <div className="gros-composer-actions flex items-center justify-between gap-3">
        <input
          ref={picker}
          type="file"
          multiple
          accept={attachmentAccept}
          className="sr-only"
          tabIndex={-1}
          aria-label="Choose attachments"
          onChange={(e) => {
            if (e.target.files) onFiles(Array.from(e.target.files))
            e.target.value = ''
          }}
        />
        <button
          type="button"
          aria-label="Attach files"
          title="Attach images, PDF, CSV or text files"
          disabled={working || files.length >= 5}
          onClick={() => picker.current?.click()}
          className={
            compact
              ? 'sr-only focus:not-sr-only'
              : 'flex size-11 items-center justify-center rounded-lg text-[var(--forest)] hover:bg-[var(--mist)] disabled:opacity-50'
          }
        >
          <Paperclip size={22} aria-hidden />
        </button>
        <button
          type="submit"
          aria-label="Send"
          disabled={!ready}
          className="flex size-11 items-center justify-center rounded-full bg-[var(--forest)] text-white disabled:cursor-not-allowed disabled:bg-[var(--stone)]"
        >
          <ArrowUp size={22} aria-hidden />
        </button>
      </div>
    </form>
  )
}
