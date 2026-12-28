'use client'

import { ActionButton } from '@/components/gros/action'
import { setProductChoice } from './product-actions'

/**
 * The owner's two choices for one product (UI-BRAND-9): push it first or
 * hide it, and the way back from each.
 */
export function ProductButtons({
  id,
  title,
  state
}: {
  id: string
  title: string
  /** `blocked`: emails cannot show it (no photo), so it cannot go first. */
  state: 'normal' | 'first' | 'hidden' | 'blocked'
}) {
  const button = (choice: 'hide' | 'first' | 'none', label: string) => (
    <ActionButton
      action={setProductChoice}
      label={label}
      spokenLabel={`${label}: ${title}`}
      kind={choice === 'first' ? 'outline' : 'quiet'}
      size="row"
      fields={{ product: id, choice }}
    />
  )
  return (
    <div className="flex items-center justify-end gap-[var(--space-1)]">
      {state === 'hidden' ? (
        button('none', 'Show again')
      ) : state === 'first' ? (
        <>
          {button('none', 'Undo first')}
          {button('hide', 'Hide')}
        </>
      ) : (
        <>
          {state === 'normal' ? button('first', 'Push first') : null}
          {button('hide', 'Hide')}
        </>
      )}
    </div>
  )
}
