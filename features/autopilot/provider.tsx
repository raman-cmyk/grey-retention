'use client'

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode
} from 'react'
import { useRouter } from 'next/navigation'
import { moveCampaignAction } from '@/features/campaign-workspace/move-actions'
import type { Pilot } from './pilot'
import { useLetter } from './use-letter'
import type { AutopilotView, DraftView } from './view'

export const dayLabel = (date: string) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
    timeZone: 'UTC'
  })
export const whenLabel = (x: { date: string | null; time: string | null }) =>
  x.date ? `${dayLabel(x.date)}${x.time ? ` at ${x.time}` : ''}` : null

/** "Mon, Jan 4 at 17:00", for the narrow list. */
export const shortWhen = (x: { date: string | null; time: string | null }) =>
  x.date
    ? `${new Date(`${x.date}T12:00:00Z`).toLocaleDateString('en-US', {
        weekday: 'short',
        month: 'short',
        day: 'numeric',
        timeZone: 'UTC'
      })}${x.time ? ` at ${x.time}` : ''}`
    : 'No day yet'

async function post<T>(path: string, input: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(input),
    cache: 'no-store'
  })
  const body = await response.json().catch(() => null)
  if (!response.ok || !body || body.error)
    throw new Error(body?.error ?? 'This did not work. Try again.')
  return body
}
const call = async (input: unknown) =>
  (await post<{ autopilot: AutopilotView | null }>('/api/v1/autopilot', input))
    .autopilot

/** What GROS did with one of his messages. */
export type PilotRun = {
  state: 'doing' | 'done' | 'failed'
  words: string
}
/** What was on his screen when he wrote it. */
export type Seen = {
  /** A question of GROS about his drafts stood in front of him. */
  facing: boolean
  draft: string | null
  version: string | null
}

function useAutopilotState(first: AutopilotView) {
  const router = useRouter()
  const [given, setGiven] = useState(first)
  const [read, setView] = useState(first)
  // He asked to go through the old drafts; without that GROS just takes over.
  const [opened, setOpened] = useState(
    first.state === 'reviewing' && first.answers.length > 0
  )
  const view = opened || !read.draft ? read : { ...read, draft: null }
  // A page refresh brings a newer view.
  if (given !== first) {
    setGiven(first)
    // The draft he reads stays in front of him while it still waits.
    const open = read.draft
    const waits =
      open &&
      first.waiting > 0 &&
      !first.answers.some((a) => a.card === open.id) &&
      !first.upcoming.some((u) => u.key === open.id)
    setView(waits ? { ...first, draft: open } : first)
  }
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  /** The design editor is open for this draft. */
  const [editing, setEditing] = useState<string | null>(null)
  const [runs, setRuns] = useState<Record<string, PilotRun>>({})
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
    }
  }, [])
  // Counts his actions, so an older look never replaces a newer answer.
  const turn = useRef(0)
  const acting = useRef(false)
  const show = useCallback(
    (next: AutopilotView | null) => {
      if (!alive.current) return
      // Autopilot was turned off, maybe in another window.
      if (next) setView(next)
      else router.refresh()
    },
    [router]
  )
  const { draft } = view
  const current = draft?.id
  const letter = useLetter(draft, view.today)

  /** One thing at a time; throws with words for him. */
  async function once<T>(work: () => Promise<T>): Promise<T> {
    if (acting.current) throw new Error('One moment, I am still busy.')
    acting.current = true
    setBusy(true)
    setError('')
    setNote('')
    try {
      return await work()
    } finally {
      acting.current = false
      turn.current++
      if (alive.current) setBusy(false)
    }
  }
  const change = (input: object) =>
    once(async () => {
      let next = await call({ ...input, current })
      // That was the last one: he is not asked whether to go on. His answer is
      // saved by now, so a failure here only leaves that question standing.
      if (opened && next?.state === 'reviewing' && !next.draft) {
        show(next)
        next = await call({ op: 'finish' }).catch(() => next)
      }
      if (alive.current && next?.state === 'running' && !next.draft)
        setOpened(false)
      show(next)
    })
  const refresh = useCallback(async () => {
    const mine = turn.current
    const next = await call({ op: 'read', current }).catch(() => undefined)
    if (next !== undefined && !acting.current && mine === turn.current)
      show(next)
  }, [show, current])
  // The refreshed page may bring another draft: read the one he has open.
  const other = !!current && given.draft?.id !== current
  useEffect(() => {
    if (other) void refresh()
  }, [other, given, refresh])
  // Only while GROS works on something, and slower the longer it takes.
  const waits = view.busy || Boolean(note)
  useEffect(() => {
    if (!waits) return
    let wait = 5_000
    let timer: ReturnType<typeof setTimeout>
    const next = () => {
      timer = setTimeout(async () => {
        if (document.visibilityState === 'visible') await refresh()
        wait = Math.min(60_000, wait * 1.3)
        if (alive.current) next()
      }, wait)
    }
    next()
    return () => clearTimeout(timer)
  }, [waits, refresh])

  const name = (title: string) => Array.from(title).slice(0, 200).join('')
  const answer = (
    one: DraftView,
    choice: 'final' | 'keep' | 'gros',
    options: { wish?: string; seen?: string | null } = {}
  ) =>
    change({
      op: 'answer',
      card: one.id,
      title: name(one.title),
      choice,
      ...(options.wish ? { wish: options.wish.slice(0, 400) } : {}),
      ...(choice === 'final' && options.seen ? { seen: options.seen } : {})
    })
  const undo = (card: string, title: string) =>
    change({ op: 'answer', card, title: name(title), choice: null })
  const stop = (key: string) => {
    const row = view.upcoming.find((u) => u.key === key)
    if (!row?.stop)
      throw new Error(
        'I cannot stop this one from here. Open it on Campaigns to pull it back.'
      )
    return 'item' in row.stop
      ? change({ op: 'stop', item: row.stop.item })
      : undo(row.stop.card, row.title)
  }
  const finish = () => change({ op: 'finish' })
  const off = () =>
    once(async () => {
      const path = '/api/v1/campaign-delivery'
      const { mode } = await post<{ mode: { mode: string; revision: number } }>(
        path,
        { op: 'mode' }
      )
      if (mode.mode === 'autopilot')
        await post(path, {
          op: 'setMode',
          mode: 'manual',
          revision: mode.revision,
          confirmed: true
        })
      router.refresh()
    })
  const move = (one: DraftView, date: string) =>
    once(async () => {
      if (!one.date || !one.canMove)
        throw new Error('The day of this draft cannot change.')
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date <= view.today)
        throw new Error('Name a day after today.')
      const result = await moveCampaignAction({
        id: one.id,
        from: one.date,
        date
      }).catch(() => ({ error: 'The day was not changed. Try again.' }))
      if ('error' in result) throw new Error(result.error)
      show(await call({ op: 'read', current }))
    })

  /** For a click: what went wrong is shown in the chat. */
  const attempt = (work: () => Promise<unknown>) => {
    void (async () => {
      try {
        await work()
      } catch (e) {
        if (alive.current)
          setError(e instanceof Error ? e.message : 'Try again.')
      }
    })()
  }
  const takeLetter = () =>
    once(async () => {
      const words = await letter.apply()
      show(await call({ op: 'read' }))
      if (alive.current) setNote(words)
    })

  /** Does what he asked for in the chat, and says what was done. */
  async function carryOut(pilot: Pilot, seen: Seen | null): Promise<string> {
    if (pilot.do === 'off') {
      await off()
      return 'Autopilot is off. What Klaviyo already scheduled still goes out.'
    }
    if (pilot.do === 'finish') {
      if (!view.waiting && view.state !== 'reviewing')
        return 'I already run your campaigns.'
      await finish()
      return 'I take it from here.'
    }
    if (pilot.do === 'drafts') {
      if (!view.waiting) return 'No draft is waiting.'
      setOpened(true)
      return 'Here is the first one.'
    }
    if (pilot.do === 'stop') {
      const row = view.upcoming.find((u) => u.key === pilot.id)
      if (!row) throw new Error('That campaign is not on the list any more.')
      await stop(row.key)
      return `“${row.title}” does not go out.`
    }
    if (pilot.do === 'undo') {
      const old = view.answers.find((a) => a.card === pilot.id && !a.used)
      if (!old) throw new Error('That answer cannot be taken back any more.')
      await undo(old.card, old.title)
      return `Taken back. “${old.title}” waits for your answer again.`
    }
    if (!draft || draft.id !== pilot.id)
      throw new Error('That draft is not open any more.')
    const wish = pilot.wish?.trim() || undefined
    switch (pilot.do) {
      case 'final':
        if (draft.notFinal) throw new Error(draft.notFinal)
        if (letter.letter)
          throw new Error(
            'You have new words open. Use them or keep the old ones first.'
          )
        // Only the email he had in front of him when he said yes.
        if (seen?.draft !== draft.id)
          throw new Error('Look at the email first, then tell me again.')
        await answer(draft, 'final', { seen: seen.version })
        return `“${draft.title}” goes out on ${whenLabel(draft)}.`
      case 'keep':
        await answer(draft, 'keep', { wish })
        return `I make a new email from “${draft.title}”.`
      case 'skip':
        await answer(draft, 'gros')
        return `“${draft.title}” is not sent.`
      case 'move':
        await move(draft, pilot.date ?? '')
        return `“${draft.title}” moved to ${dayLabel(pilot.date!)}.`
      case 'change':
        if (letter.canWrite) {
          if (!wish) throw new Error('Tell me what to change in it.')
          await once(() => letter.write(wish.slice(0, 300)))
          return 'Here are the new words.'
        }
        if (draft.referenceCampaign && draft.html && !draft.notFinal) {
          setEditing(draft.id)
          return 'I opened the design, so you can change it there.'
        }
        await answer(draft, 'keep', { wish })
        return `I make a new email from “${draft.title}”.`
    }
  }
  async function run(key: string, pilot: Pilot, seen: Seen | null) {
    const set = (run: PilotRun) =>
      alive.current && setRuns((all) => ({ ...all, [key]: run }))
    set({ state: 'doing', words: '' })
    try {
      set({ state: 'done', words: await carryOut(pilot, seen) })
    } catch (e) {
      set({
        state: 'failed',
        words: e instanceof Error ? e.message : 'This did not work. Try again.'
      })
    }
  }
  return {
    view,
    busy,
    error,
    note,
    letter,
    editing: draft && editing === draft.id ? draft : null,
    closeEditor: () => {
      setEditing(null)
      void refresh()
    },
    openEditor: () => draft && setEditing(draft.id),
    attempt,
    answer,
    undo,
    stop,
    finish,
    /** Go through the old drafts one by one. */
    openDrafts: () => setOpened(true),
    off,
    move,
    takeLetter,
    runs,
    run
  }
}

export type Autopilot = ReturnType<typeof useAutopilotState>
const Context = createContext<Autopilot | null>(null)

/** ASK-CHAT-001: one Autopilot for the whole chat: messages, email and header. */
export function AutopilotProvider({
  view,
  children
}: {
  view: AutopilotView
  children: ReactNode
}) {
  return (
    <Context.Provider value={useAutopilotState(view)}>
      {children}
    </Context.Provider>
  )
}
/** null: this store, or this person, has no Autopilot. */
export const useAutopilot = () => useContext(Context)

const slot = 'gros-asked'
/** Only the tab that asked carries an order out, and only once. */
export function rememberAsked(turn: string, seen: Seen) {
  try {
    sessionStorage.setItem(slot, JSON.stringify({ turn, ...seen }))
  } catch {
    // Without storage he gets a button instead.
  }
}
export function takeAsked(turn: string): Seen | null {
  try {
    const asked = JSON.parse(sessionStorage.getItem(slot) ?? 'null')
    if (asked?.turn !== turn) return null
    sessionStorage.removeItem(slot)
    return {
      facing: asked.facing === true,
      draft: asked.draft ?? null,
      version: asked.version ?? null
    }
  } catch {
    return null
  }
}
