'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { saveBrandPopup, type ActionAnswer } from './actions'
import { prefillPrivacy } from './brand-values'
import type { PopupContent } from './content'
import {
  draftReducer,
  same,
  startDraft,
  type DraftAction
} from './draft-history'
import {
  clearPopupDraft,
  isRedirect,
  keepPopupDraft,
  restorePopupDraft,
  stalePopupAction,
  type PopupDraft
} from './draft-recovery'
import type { PopupEditorView } from './page-model'

const lines = (s: string) =>
  s
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean)

const asDraft = (popup: PopupEditorView['popup']): PopupDraft => ({
  name: popup.name,
  content: popup.content,
  origins: popup.content.origins.join('\n'),
  include: popup.content.display.include.join('\n'),
  exclude: popup.content.display.exclude.join('\n')
})

/** The popup as it would be saved: the addresses as lists. */
const contentOf = (draft: PopupDraft): PopupContent => ({
  ...draft.content,
  origins: lines(draft.origins),
  display: {
    ...draft.content.display,
    include: lines(draft.include),
    exclude: lines(draft.exclude)
  }
})

export type SaveAnswer = ActionAnswer & {
  revision?: number
  /** The app was updated; the edits are backed up, a reload continues. */
  reload?: boolean
  /** His session ended; the edits are still on screen. */
  signIn?: boolean
  /** The server itself said no: someone may have saved a newer version. */
  refused?: boolean
}

/** Only asked after a save failed, to say why. */
const signedOut = () =>
  fetch('/api/v1/me', { cache: 'no-store' })
    .then((answer) => answer.status === 401)
    .catch(() => false)

/**
 * POP-EDIT-001: the draft on screen. It holds every change with one undo
 * history, keeps a backup of unsaved work in this tab, and saves. A newer
 * saved version never replaces unsaved work, nor the other way round.
 */
export function usePopupDraft(view: PopupEditorView, readOnly: boolean) {
  const { popup, template } = view
  const prefilled = view.prefilledPrivacy ?? false
  const [state, setState] = useState(() =>
    startDraft(asDraft(popup), popup.revision, prefilled)
  )
  // The newest state, also for work that started before the last render.
  const latest = useRef(state)
  const send = (action: DraftAction) => {
    latest.current = draftReducer(latest.current, action)
    setState(latest.current)
  }
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const inFlight = useRef<Promise<SaveAnswer> | null>(null)
  const handled = useRef<number | null>(null)
  const leaving = useRef(false)

  const { draft, revision } = state
  const dirty = useMemo(
    () => !same(state.draft, state.saved),
    [state.draft, state.saved]
  )
  const content = useMemo(() => contentOf(draft), [draft])

  useEffect(() => {
    if (handled.current === popup.revision) return
    if (handled.current !== null) {
      // Our own save already moved on: keep the history and what is open.
      if (popup.revision <= revision) {
        handled.current = popup.revision
        return
      }
      // Unsaved work stays, on the version it was made from.
      if (dirty || saving) return
    }
    const first = handled.current === null
    handled.current = popup.revision
    // After this render: the server's page and the first one here match.
    queueMicrotask(() => {
      const backup =
        readOnly || !same(latest.current.draft, latest.current.saved)
          ? null
          : restorePopupDraft({
              popupId: popup.id,
              revision: popup.revision,
              templateVersion: template.version
            })
      // A fresh open already shows the saved version.
      if (backup || !first)
        send({
          type: 'load',
          saved: asDraft(popup),
          revision: popup.revision,
          prefilled,
          backup: backup && {
            ...backup,
            content: prefillPrivacy(
              backup.content,
              popup.content.values.privacyUrl
            )
          }
        })
      setReady(true)
    })
  }, [popup, template.version, prefilled, readOnly, revision, dirty, saving])

  const scope = (at: number) => ({
    popupId: popup.id,
    revision: at,
    templateVersion: template.version
  })
  const backUp = () =>
    keepPopupDraft(scope(latest.current.revision), latest.current.draft)

  // The backup follows the draft; once everything is undone there is none.
  useEffect(() => {
    if (!ready || readOnly) return
    const at = {
      popupId: popup.id,
      revision,
      templateVersion: template.version
    }
    if (dirty) keepPopupDraft(at, draft)
    else clearPopupDraft(at)
  }, [ready, readOnly, dirty, draft, revision, popup.id, template.version])

  useEffect(() => {
    if (!dirty) return
    const ask = (event: BeforeUnloadEvent) => {
      if (leaving.current) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', ask)
    return () => window.removeEventListener('beforeunload', ask)
  }, [dirty])

  const saveOnce = async (): Promise<SaveAnswer> => {
    const sent = latest.current.draft
    const expected = latest.current.revision
    if (!sent.name.trim()) return { error: 'Give the popup a name.' }
    backUp()
    try {
      const result = await saveBrandPopup({
        id: popup.id,
        expected,
        name: sent.name,
        content: contentOf(sent)
      })
      if (result.revision) {
        clearPopupDraft(scope(expected))
        send({ type: 'saved', draft: sent, revision: result.revision })
        return result
      }
      return { ...result, refused: true }
    } catch (error) {
      const backedUp = backUp()
      if (isRedirect(error)) {
        // Signed out: the backup waits in this tab until he is back.
        leaving.current = backedUp
        throw error
      }
      if (!stalePopupAction(error) && (await signedOut()))
        return {
          error: 'You are signed out. Sign in, then save again.',
          signIn: true
        }
      if (!stalePopupAction(error))
        return {
          error:
            'Your changes could not be saved. Your edits are still here. Try again.'
        }
      return backedUp
        ? {
            error:
              'The editor was updated. Your unsaved changes are backed up in this tab. Reload to continue.',
            reload: true
          }
        : {
            error:
              'The editor was updated, but this browser could not back up your edits. Keep this tab open and try saving again.'
          }
    }
  }

  /** Saves what is on screen; one save at a time. */
  const save = async (): Promise<SaveAnswer> => {
    // A second press while one runs is the same save, unless he typed since.
    while (inFlight.current) {
      const sent = latest.current.draft
      const result = await inFlight.current
      if (!result.revision) return result
      if (same(sent, latest.current.saved)) return result
    }
    const run = saveOnce()
    inFlight.current = run
    setSaving(true)
    try {
      return await run
    } finally {
      inFlight.current = null
      setSaving(false)
    }
  }

  return {
    ...draft,
    draft,
    /** With the website and page addresses as they would be saved. */
    draftContent: content,
    revision,
    dirty,
    /** Something waits for a save, typed or filled in by GROS. */
    unsaved: dirty || state.prefilled,
    saving,
    ready,
    recovered: state.recovered && dirty,
    /** Someone saved this popup after the draft was opened. */
    newerSaved: popup.revision > revision && dirty && !saving,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
    change: (next: Partial<PopupDraft>) =>
      send({ type: 'change', next, at: Date.now() }),
    undo: () => send({ type: 'undo' }),
    redo: () => send({ type: 'redo' }),
    save,
    /** The draft this very moment, for work that took a while. */
    now: () => ({
      draft: latest.current.draft,
      content: contentOf(latest.current.draft),
      revision: latest.current.revision
    }),
    /** Unsaved work wins over the newer saved version at the next save. */
    keepMine: () => {
      clearPopupDraft(scope(latest.current.revision))
      handled.current = popup.revision
      send({ type: 'rebase', saved: asDraft(popup), revision: popup.revision })
    },
    /** Throws unsaved work away and shows what is saved. */
    discard: () => {
      clearPopupDraft(scope(latest.current.revision))
      handled.current = popup.revision
      const behind = popup.revision < latest.current.revision
      send({
        type: 'load',
        saved: behind ? latest.current.saved : asDraft(popup),
        revision: behind ? latest.current.revision : popup.revision,
        prefilled
      })
    },
    backUp,
    /** The next page load was his own choice: the browser need not ask. */
    allowLeave: () => {
      leaving.current = true
    }
  }
}
