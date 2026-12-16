import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { discover } from './preflight.mjs'

export function daemonConfig(env = process.env) {
  const base = new URL(
    env.GROS_APP_URL ?? 'https://grey-retention-app.vercel.app'
  )
  const secret = env.FIGMA_WORKER_SECRET ?? env.CRON_SECRET
  if (
    base.protocol !== 'https:' ||
    base.username ||
    base.password ||
    !secret ||
    secret.trim().length < 32
  )
    throw Error('worker_https_endpoint_and_secret_required')
  if (
    env.FIGMA_TARGET_JOB &&
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      env.FIGMA_TARGET_JOB
    )
  )
    throw Error('invalid_worker_setting:FIGMA_TARGET_JOB')
  const integer = (key, fallback, min, max) => {
    const value = env[key] === undefined ? fallback : Number(env[key])
    if (!Number.isInteger(value) || value < min || value > max)
      throw Error('invalid_worker_setting:' + key)
    return value
  }
  return {
    directory: resolve(env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof'),
    pollMs: integer('FIGMA_POLL_INTERVAL_MS', 15000, 5000, 60000),
    timeoutMs: integer('FIGMA_JOB_TIMEOUT_MS', 3600000, 60000, 7200000),
    port: integer('FIGMA_HEALTH_PORT', 8090, 1024, 65535)
  }
}
export function runOneProcess(config, { signal, spawnFn = spawn } = {}) {
  if (signal?.aborted) return Promise.reject(Error('worker_stopped'))
  return new Promise((resolveRun, reject) => {
    const child = spawnFn(
      process.execPath,
      [
        '--import',
        './scripts/ts-register.mjs',
        'workers/figma-proof/serve.mjs'
      ],
      {
        cwd: process.cwd(),
        env: process.env,
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: process.platform !== 'win32'
      }
    )
    let output = '',
      settled = false,
      killTimer
    const stop = () => {
      try {
        if (process.platform !== 'win32') process.kill(-child.pid, 'SIGTERM')
        else child.kill('SIGTERM')
      } catch {}
      killTimer = setTimeout(() => {
        try {
          if (process.platform !== 'win32') process.kill(-child.pid, 'SIGKILL')
          else child.kill('SIGKILL')
        } catch {}
      }, 5000)
      killTimer.unref()
    }
    const timer = setTimeout(stop, config.timeoutMs)
    const finish = (error, value) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      clearTimeout(killTimer)
      signal?.removeEventListener('abort', stop)
      if (error) reject(error)
      else resolveRun(value)
    }
    signal?.addEventListener('abort', stop, { once: true })
    child.stdout.on('data', (chunk) => {
      output = (output + chunk.toString()).slice(-16384)
    })
    // Drain private CLI diagnostics without placing account data, URLs or credentials in service logs.
    child.stderr.on('data', () => {})
    child.once('error', () => finish(Error('worker_process_failed')))
    child.once('close', (code) => {
      if (code !== 0) return finish(Error('worker_run_failed'))
      const line = output.trim().split('\n').at(-1)
      try {
        const result = JSON.parse(line)
        if (![0, 1].includes(result.completed)) throw Error('bad')
        finish(null, result)
      } catch {
        finish(Error('worker_receipt_missing'))
      }
    })
    if (signal?.aborted) stop()
  })
}
export async function pollWorker(
  config,
  {
    signal,
    checkConnection = discover,
    runOne = runOneProcess,
    sleep,
    log = console.log,
    onStatus = () => {}
  } = {}
) {
  const wait =
    sleep ??
    ((ms) =>
      new Promise((resolveWait) => {
        const done = () => {
          clearTimeout(timer)
          signal?.removeEventListener('abort', done)
          resolveWait()
        }
        const timer = setTimeout(done, ms)
        signal?.addEventListener('abort', done, { once: true })
        if (signal?.aborted) done()
      }))
  let connected = false,
    failures = 0
  while (!signal?.aborted) {
    try {
      if (!connected) {
        const state = await checkConnection(config.directory)
        connected = state.status === 'connected'
        if (!connected) {
          onStatus({ status: 'needs_connection', connected: false })
          await wait(30000)
          continue
        }
      }
      onStatus({ status: 'running', connected: true })
      const result = await runOne(config, { signal })
      failures = 0
      onStatus({ status: 'waiting', connected: true })
      log(
        JSON.stringify({
          event: 'figma_worker_poll',
          completed: result.completed
        })
      )
      await wait(config.pollMs)
    } catch {
      connected = false
      failures++
      onStatus({ status: 'error', connected: false })
      log(
        JSON.stringify({
          event: 'figma_worker_paused',
          reason: 'inspect_private_receipts',
          failures
        })
      )
      // Polls claim a new eligible queue item. Unknown native/model outcomes are never requeued here.
      await wait(Math.min(60000, config.pollMs * 2 ** Math.min(failures, 3)))
    }
  }
  onStatus({ status: 'stopped', connected: false })
}
export async function startDaemon(env = process.env) {
  const config = daemonConfig(env),
    controller = new AbortController()
  let health = { status: 'starting', connected: false }
  const server = createServer((request, response) => {
    if (request.url !== '/health') {
      response.writeHead(404)
      response.end()
      return
    }
    response.writeHead(health.connected ? 200 : 503, {
      'content-type': 'application/json',
      'cache-control': 'no-store'
    })
    response.end(JSON.stringify(health))
  })
  await new Promise((ready, fail) => {
    server.once('error', fail)
    server.listen(config.port, '127.0.0.1', ready)
  })
  const stop = () => controller.abort()
  process.once('SIGINT', stop)
  process.once('SIGTERM', stop)
  try {
    await pollWorker(config, {
      signal: controller.signal,
      onStatus: (state) => {
        health = state
      }
    })
  } finally {
    server.close()
    process.removeListener('SIGINT', stop)
    process.removeListener('SIGTERM', stop)
  }
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
)
  startDaemon().catch(() => {
    console.error('figma_worker_start_failed')
    process.exitCode = 1
  })
