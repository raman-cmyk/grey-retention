'use client'
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction
} from 'react'
import { z } from 'zod'
import {
  setupInputSchema,
  setupRowSchema,
  type SetupInput,
  type SetupRow
} from './setup-contract'
import { setupCall } from './setup-client'
import {
  restoreSession,
  sessionInput,
  checkpointInput,
  SendSessionWriter,
  type SendSession
} from './send-session'

const cachedSession = z.object({
  input: setupInputSchema,
  row: setupRowSchema.nullable(),
  built: z.boolean()
})
export function useSendSession({
  send,
  setSend,
  scope,
  date,
  seed,
  resume
}: {
  send: SendSession
  setSend: Dispatch<SetStateAction<SendSession>>
  scope?: string
  date: string
  seed?: Partial<SetupInput>
  resume?: string
}) {
  const latest = useRef({ send, date, seed })
  useLayoutEffect(() => {
    latest.current = { send, date, seed }
  }, [send, date, seed])
  const writer = useRef<SendSessionWriter | null>(null)
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)
  const key = scope ? `gros-send-email:${scope}` : null
  useEffect(() => {
    let live = true
    async function load() {
      try {
        const raw = key && !resume ? localStorage.getItem(key) : null
        if (!raw) return
        const cached = cachedSession.parse(JSON.parse(raw))
        const progress = cached.input.conversation
        if (!progress) return
        // Immediate local checkpoint covers closing before the save response.
        const restored = {
          ...progress,
          answers: { ...progress.answers, offer: progress.answers.offer },
          row: cached.row,
          input: cached.input,
          built: cached.built,
          building: false,
          failed: false
        }
        setSend(restored)
        const result = await setupCall<{ setup: SetupRow | null }>({
          op: 'recover',
          request: progress.request
        })
        if (!live) return
        const row = result.setup ? setupRowSchema.parse(result.setup) : null
        writer.current = new SendSessionWriter(progress.request, row)
        if (row?.state === 'submitted') setSend(restoreSession(row) ?? restored)
        else
          setSend((s) => (s.request === progress.request ? { ...s, row } : s))
      } catch {
        if (live)
          setError(
            'Saved email progress could not be refreshed. Your choices are still here. Retry saving before generating.'
          )
      } finally {
        if (live) setReady(true)
      }
    }
    void load()
    return () => {
      live = false
    }
  }, [key, setSend, resume])

  const persist = useCallback(
    async (input?: SetupInput, expectedRequest?: string) => {
      const current = latest.current
      if (expectedRequest && current.send.request !== expectedRequest)
        throw new Error(
          'This email is no longer open. Resume its saved campaign to continue.'
        )
      if (!current.send.request)
        throw new Error('Reopen your email to continue saving.')
      if (writer.current?.request !== current.send.request)
        writer.current = new SendSessionWriter(
          current.send.request,
          current.send.row
        )
      const body = input
        ? checkpointInput(input, current.send)
        : sessionInput(current.send, current.date, current.seed)
      try {
        const row = await writer.current.save(body)
        setSend((s) =>
          s.request === current.send.request && s.row !== row
            ? row.state === 'submitted'
              ? (restoreSession(row) ?? { ...s, row, built: true })
              : { ...s, row }
            : s
        )
        if (latest.current.send.request === current.send.request) setError('')
        return row
      } catch (e) {
        if (latest.current.send.request === current.send.request)
          setError(
            e instanceof Error
              ? e.message
              : 'Your email could not be saved. Retry saving to continue.'
          )
        throw e
      }
    },
    [setSend]
  )
  useEffect(() => {
    if (!ready || !key || !send.request) return
    const input = sessionInput(send, date, seed)
    try {
      localStorage.setItem(
        key,
        JSON.stringify({ input, row: send.row, built: send.built })
      )
    } catch {
      queueMicrotask(() =>
        setError(
          'Browser recovery is unavailable. Keep this page open until your email is saved.'
        )
      )
    }
    if (send.building || send.built) return
    const timer = setTimeout(() => {
      void persist().catch(() => {})
    }, 400)
    return () => clearTimeout(timer)
  }, [ready, key, send, date, seed, attempt, persist])
  return {
    ready,
    error,
    persist,
    retry: () => setAttempt((n) => n + 1),
    clear: () => {
      if (key) {
        try {
          localStorage.removeItem(key)
        } catch {}
      }
      writer.current = null
    }
  }
}
