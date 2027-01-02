import { noAnswers, sendSeed } from './send-brief'
import { sendProgressSchema, type SendProgress } from './send-progress'
import {
  setupRowSchema,
  type SetupInput,
  type SetupRow
} from './setup-contract'
import type { SendTalk } from './send-chat'
import { setupCall } from './setup-client'

export type SendSession = SendTalk & {
  design: string | null
  request: string | null
  row: SetupRow | null
  input?: SetupInput
  built: boolean
  finished?: boolean
  building: boolean
  failed: boolean
  check: number
  autoBuild?: boolean
}
export const emptySend: SendSession = {
  step: 1,
  answers: noAnswers,
  products: [],
  log: [],
  chat: null,
  ask: null,
  design: null,
  request: null,
  row: null,
  built: false,
  building: false,
  failed: false,
  rewrite: null,
  check: 0
}
export function sessionProgress(send: SendSession): SendProgress {
  return sendProgressSchema.parse({
    version: 1,
    request: send.request,
    step: send.step,
    beside: send.beside,
    answers: send.answers,
    products: send.products,
    log: send.log.slice(-200),
    chat: send.chat,
    ask: send.ask,
    rewrite: send.rewrite,
    design: send.design,
    check: send.check,
    autoBuild: !!send.autoBuild
  })
}
export function sessionInput(
  send: SendSession,
  date: string,
  seed?: Partial<SetupInput>
): SetupInput {
  const input: SetupInput = {
    mode: 'single',
    title: 'One email',
    brief: '',
    date,
    time: '10:00',
    channel: 'email_design',
    playbook: null,
    intensity: 'balanced',
    productIds: [],
    audience: '',
    offerCode: null,
    reference: null,
    references: {},
    skipped: [],
    ...send.row?.input,
    ...send.input,
    ...seed,
    ...sendSeed(send.answers, send.products, send.design),
    conversation: sessionProgress(send)
  }
  return checkpointInput(input, send)
}
export function checkpointInput(
  input: SetupInput,
  send: SendSession
): SetupInput {
  const checkpoint = { ...input, conversation: sessionProgress(send) }
  // Typed history also lives in the GROS chat. Keep the full confirmed brief
  // and all selections; trim only old transcript lines to fit the existing row limit.
  while (
    new TextEncoder().encode(JSON.stringify(checkpoint)).length > 18000 &&
    checkpoint.conversation.log.length
  )
    checkpoint.conversation.log.shift()
  return checkpoint
}
export function restoreSession(row: SetupRow): SendSession | null {
  const progress = row.input.conversation
  if (!progress) return null
  return {
    ...progress,
    answers: { ...progress.answers, offer: progress.answers.offer },
    row,
    input: row.input,
    built: row.state === 'submitted',
    building: false,
    failed: false
  }
}

function stableJson(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v)
      ? v.map(sort)
      : v && typeof v === 'object'
        ? Object.fromEntries(
            Object.entries(v)
              .sort(([a], [b]) => a.localeCompare(b))
              .map(([key, item]) => [key, sort(item)])
          )
        : v
  return JSON.stringify(sort(value))
}

/** Serialize autosaves and build saves against one optimistic revision. */
export class SendSessionWriter {
  private row: SetupRow | null
  private queue: Promise<unknown> = Promise.resolve()
  private uncertain = true
  constructor(
    readonly request: string,
    row: SetupRow | null = null
  ) {
    this.row = row
  }
  save(input: SetupInput): Promise<SetupRow> {
    const run = this.queue
      .catch(() => {})
      .then(async () => {
        if (this.uncertain) {
          const recovered = await setupCall<{ setup: SetupRow | null }>({
            op: 'recover',
            request: this.request
          })
          if (recovered.setup) {
            const current = setupRowSchema.parse(recovered.setup)
            // Recover a lost reply, but never overwrite somebody else's newer choices.
            if (
              this.lastAttempt &&
              (!this.row || current.revision !== this.row.revision) &&
              stableJson(current.input) !== this.lastAttempt
            )
              throw new Error(
                'This email changed in another window. Resume the saved email before continuing.'
              )
            this.row = current
          }
          this.uncertain = false
        }
        if (this.row?.state === 'submitted') return this.row
        if (this.row && stableJson(this.row.input) === stableJson(input))
          return this.row
        this.lastAttempt = stableJson(input)
        try {
          const result = await setupCall<{ setup: SetupRow }>({
            op: 'save',
            request: this.request,
            id: this.row?.id ?? null,
            revision: this.row?.revision ?? 0,
            input
          })
          this.row = setupRowSchema.parse(result.setup)
          return this.row
        } catch (e) {
          this.uncertain = true
          throw e
        }
      })
    this.queue = run
    return run
  }
  private lastAttempt = ''
}
