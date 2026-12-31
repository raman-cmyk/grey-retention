'use client'

import { useCallback, useState, type ReactNode } from 'react'
import { Plus } from 'lucide-react'
import {
  ActionButton,
  type ActionResult,
  type ServerAction
} from '@/components/gros/action'
import { Button, buttonClasses } from '@/components/gros/button'
import { Field } from '@/components/gros/input'

/**
 * UI-BRAND-12: the owner's own angle. The form is closed until he asks for
 * it, sits under the card's title and closes once the angle is saved.
 */
export function AddOwnAngle({
  action,
  chars,
  title,
  undo
}: {
  action: ServerAction
  chars: { words: number; niche: number }
  /** The card's title and its line, on the left of the button. */
  title: ReactNode
  /** Undo of his latest decision, beside the button. */
  undo: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const save = useCallback(
    async (state: ActionResult, form: FormData) => {
      const result = await action(state, form)
      if (!result.error) setOpen(false)
      return result
    },
    [action]
  )
  return (
    <div className="flex flex-col gap-[var(--space-5)]">
      <div className="flex items-start justify-between gap-[var(--space-6)]">
        {title}
        <div className="flex shrink-0 items-start gap-[var(--space-2)]">
          {undo}
          {open ? null : (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className={buttonClasses('outline', 'row')}
            >
              <Plus aria-hidden size={18} />
              Add your own
            </button>
          )}
        </div>
      </div>
      {open ? (
        <div className="flex max-w-[720px] flex-col gap-[var(--space-2)]">
          <ActionButton action={save} label="Add angle" size="row">
            <Field
              label="Why people buy"
              name="words"
              maxLength={chars.words}
              autoFocus
              required
            />
            <Field
              label="Only for (empty when it fits everyone)"
              name="niche"
              maxLength={chars.niche}
            />
          </ActionButton>
          <div className="-ml-[var(--space-3)]">
            <Button
              kind="quiet"
              label="Cancel"
              onClick={() => setOpen(false)}
            />
          </div>
        </div>
      ) : null}
    </div>
  )
}
