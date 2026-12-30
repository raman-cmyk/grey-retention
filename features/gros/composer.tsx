'use client'
import { useRef, useState } from 'react'
import { FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react'
import { ChatBar, chatBarButton } from '@/components/ui/chat-bar'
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
  const picker = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const ready =
    !working &&
    !files.some((f) => f.uploading || f.error) &&
    !!(question.trim() || files.length)
  return (
    <div
      className={compact ? 'campaign-modal-footer mt-auto' : undefined}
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
    >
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
      <ChatBar
        id="gros-message"
        name="question"
        label={
          revision
            ? 'What would you like to change?'
            : compact
              ? 'What do you want to send?'
              : 'Your question'
        }
        placeholder={
          revision
            ? 'Tell GROS what to change…'
            : compact
              ? 'Tell GROS what you want to send…'
              : 'Ask GROS…'
        }
        value={question}
        onChange={onQuestion}
        onSend={onSend}
        maxLength={5000}
        disabled={working}
        canSend={ready}
        className={dragging ? 'outline-2 outline-[var(--forest)]' : undefined}
        onPaste={(e) => {
          if (e.clipboardData.files.length) {
            e.preventDefault()
            onFiles(Array.from(e.clipboardData.files))
          }
        }}
        start={
          <button
            type="button"
            aria-label="Attach files"
            title="Attach images, PDF, CSV or text files"
            disabled={working || files.length >= 5}
            onClick={() => picker.current?.click()}
            className={chatBarButton}
          >
            <Paperclip size={20} aria-hidden />
          </button>
        }
        above={
          files.length ? (
            <ul aria-label="Attached files" className="flex flex-wrap gap-2">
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
          ) : undefined
        }
      />
    </div>
  )
}
