import { stripCanvasCredentials } from '../../features/figma-design/canvas-data.ts'
import { query } from '@anthropic-ai/claude-agent-sdk'
import {
  mkdir,
  readFile,
  writeFile,
  rename,
  rm,
  appendFile
} from 'node:fs/promises'
import { resolve, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { options } from './preflight.mjs'
import { checkedRequest } from './proof-policy.mjs'

export async function atomicJson(path, value) {
  const temporary = path + '.' + randomUUID() + '.tmp'
  await writeFile(temporary, JSON.stringify(value), { mode: 0o600 })
  await rename(temporary, path)
}
/** One operator command, never a model prompt or arbitrary caller-provided command. */
export async function invoke(directory, kind = 'call', queryFn = query) {
  if (!['call', 'tools'].includes(kind)) throw new Error('unknown_command')
  const controller = new AbortController(),
    timer = setTimeout(() => controller.abort(), 120000)
  const base = options(directory)
  base.env.ANTHROPIC_API_KEY = undefined
  base.env.CLAUDE_CODE_OAUTH_TOKEN = undefined
  const session = queryFn({
    prompt: kind === 'call' ? '/gros-figma-call' : '/gros-figma-tools',
    options: {
      ...base,
      abortController: controller,
      plugins: [{ type: 'local', path: resolve('workers/figma-proof/plugin') }],
      maxTurns: 1
    }
  })
  let answer = null
  try {
    for await (const message of session)
      if (message.type === 'result') {
        if (message.total_cost_usd !== 0)
          throw new Error('unexpected_model_usage')
        answer = {
          subtype: message.subtype,
          costUsd: 0,
          result: message.result ?? '',
          runtimeSessionId: message.session_id
        }
      }
    if (!answer || answer.subtype !== 'success')
      throw new Error('command_incomplete')
    return answer
  } finally {
    clearTimeout(timer)
    session.close()
  }
}
/** Operator-only durable execution: a lost write result is never blindly replayed. */
export async function runStage(
  directory,
  stage,
  request,
  binding,
  invokeFn = invoke
) {
  if (!/^[a-z][a-z0-9-]{0,50}$/.test(stage)) throw new Error('invalid_stage')
  checkedRequest(request, binding)
  if (request.tool === 'use_figma') {
    const code = stripCanvasCredentials(request.args.code)
    request = { ...request, args: { ...request.args, code } }
    binding = { ...binding, code }
  }
  const lock = join(directory, 'stage.lock'),
    intent = join(directory, stage + '.intent.json'),
    receipt = join(directory, stage + '.receipt.json')
  await mkdir(directory, { recursive: true, mode: 0o700 })
  await mkdir(lock, { mode: 0o700 })
  try {
    // Receipts can be inspected by an explicit recovery step, not replayed implicitly.
    for (const path of [intent, receipt]) {
      try {
        await readFile(path)
        throw new Error('stage_requires_reconciliation')
      } catch (error) {
        if (error.code !== 'ENOENT') throw error
      }
    }
    await atomicJson(join(directory, 'binding.json'), binding)
    await atomicJson(join(directory, 'request.json'), request)
    await writeFile(intent, JSON.stringify({ stage, tool: request.tool }), {
      flag: 'wx',
      mode: 0o600
    })
    await rm(join(directory, 'response.json'), { force: true })
    const execution = await invokeFn(directory, 'call')
    const provider = JSON.parse(
      await readFile(join(directory, 'response.json'), 'utf8')
    )
    await atomicJson(receipt, { stage, execution, provider })
    await appendFile(
      join(directory, 'usage.jsonl'),
      JSON.stringify({
        stage,
        claudeCostUsd: execution.costUsd,
        figmaCredits:
          request.tool === 'generate_image'
            ? 'included_credits_provider_metered'
            : null
      }) + '\n',
      { mode: 0o600 }
    )
    // Keep both intent and receipt until caller validates and checkpoints the domain output.
    return { execution, provider }
  } finally {
    await rm(lock, { recursive: true, force: true })
  }
}
