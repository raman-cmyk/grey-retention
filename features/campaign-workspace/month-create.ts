import { planSetup, type Planned, type PlanOptions } from './month-board'
import type { SetupInput, SetupRow } from './setup-contract'

type Call = <T>(input: unknown) => Promise<T>
const statusOf = (error: unknown) =>
  (error as { status?: unknown } | null)?.status

/** The same email of the same plan always asks with the same id. */
export async function planRequest(chat: string, c: Planned) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(
        [chat, c.date, c.title.trim().toLowerCase()].join('\n')
      )
    )
  ).slice(0, 16)
  bytes[6] = (bytes[6]! & 0x0f) | 0x80
  bytes[8] = (bytes[8]! & 0x3f) | 0x80
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('')
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20)
  ].join('-')
}

/**
 * CAMP-MONTH-001: one email of the plan. Pressed twice, in two windows or
 * after a closed one: the server knows the request, so it is one email.
 */
export async function makePlanned(
  chat: string,
  c: Planned,
  options: PlanOptions,
  call: Call,
  wait: (ms: number) => Promise<void>
) {
  const input = planSetup(c, options)
  const save = (request: string, from?: SetupRow) =>
    call<{ setup: SetupRow }>({
      op: 'save',
      request,
      id: from?.id ?? null,
      revision: from?.revision ?? 0,
      input
    })
  const request = await planRequest(chat, c)
  let setup: SetupRow
  try {
    // The server takes ten new setups a minute; a month can have sixteen.
    setup = (await whenFree(() => save(request), wait)).setup
  } catch (error) {
    if (statusOf(error) !== 409) throw error
    // Started before with other choices: that one is used, never a second.
    const { setups } = await call<{ setups: SetupRow[] }>({ op: 'list' })
    const started = setups.find((s) => sameEmail(s.input, input))
    if (started?.state === 'submitted') return
    setup = started
      ? (await save(crypto.randomUUID(), started)).setup
      : (await whenFree(() => save(crypto.randomUUID()), wait)).setup
  }
  if (setup.state !== 'submitted')
    await call({
      op: 'build',
      id: setup.id,
      revision: setup.revision,
      confirmed: true
    })
}
const sameEmail = (a: SetupInput, b: SetupInput) =>
  a.date === b.date && a.title === b.title

async function whenFree<T>(
  run: () => Promise<T>,
  wait: (ms: number) => Promise<void>
) {
  for (let tries = 0; ; tries++)
    try {
      return await run()
    } catch (error) {
      if (statusOf(error) !== 429 || tries >= 5) throw error
      await wait(15_000)
    }
}
