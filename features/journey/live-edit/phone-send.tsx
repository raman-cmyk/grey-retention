'use client'
import { Smartphone, X } from 'lucide-react'
import { useId, useRef, useState } from 'react'
import { ActionButton } from '@/components/gros/action'
import { buttonClasses } from '@/components/gros/button'
import { Field } from '@/components/gros/input'
import { sendPhone } from './actions'

export type PhoneFields = {
  flow: string
  message: string
  /** The draft the owner sees. */
  seen: string
}

/** One real test email of what is shown, to the owner's own inbox. */
export function PhoneSend({
  fields,
  version,
  note,
  inbox
}: {
  fields: PhoneFields
  version: 'live' | 'new'
  /** Which version goes, when there are two. */
  note: string | null
  /** The address the owner signs in with. */
  inbox: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const title = useId()
  // Opened again: without the last answer.
  const [time, setTime] = useState(0)
  return (
    <>
      <button
        type="button"
        className={buttonClasses('outline', 'row')}
        onClick={() => {
          setTime((n) => n + 1)
          dialog.current?.showModal()
        }}
      >
        <Smartphone aria-hidden size={18} />
        Send to my phone
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={title}
        onClick={(event) => {
          if (event.target === event.currentTarget) event.currentTarget.close()
        }}
        className="m-auto w-[min(440px,calc(100%-2rem))] rounded-[var(--radius-lg)] bg-[var(--white)] p-0 text-[var(--ink)] backdrop:bg-black/40"
      >
        <div className="flex flex-col gap-[var(--space-4)] p-[var(--space-6)]">
          <div className="flex items-start justify-between gap-[var(--space-3)]">
            <h2 id={title} className="type-page-title">
              Send to my phone
            </h2>
            <button
              type="button"
              aria-label="Close"
              onClick={() => dialog.current?.close()}
              className="-mt-2 -mr-2 grid size-11 shrink-0 cursor-pointer place-items-center rounded-full"
            >
              <X aria-hidden size={20} />
            </button>
          </div>
          <p className="type-body">
            {note ? `${note} ` : ''}Klaviyo sends one test email to this
            address. Open it on your phone. No customer gets it.
          </p>
          <ActionButton
            key={time}
            action={sendPhone}
            label="Send test email"
            fields={{ ...fields, version }}
          >
            <Field
              label="Your email"
              name="to"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              defaultValue={inbox}
            />
            <p className="type-caption text-[var(--stone)]">
              Names and products can be empty in a test
            </p>
          </ActionButton>
        </div>
      </dialog>
    </>
  )
}
