// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'
import { daemonConfig, pollWorker, runOneProcess } from './daemon.mjs'
const config = daemonConfig({
  GROS_APP_URL: 'https://gros.example',
  FIGMA_WORKER_SECRET: 'x'.repeat(40)
})
describe('persistent native worker', () => {
  it('requires a trusted endpoint and bounded polling/runtime settings', () => {
    expect(() =>
      daemonConfig({
        FIGMA_WORKER_SECRET: 'x'.repeat(40),
        FIGMA_TARGET_JOB: 'not-a-job'
      })
    ).toThrow('FIGMA_TARGET_JOB')
    expect(() =>
      daemonConfig({
        GROS_APP_URL: 'http://gros.example',
        FIGMA_WORKER_SECRET: 'x'.repeat(40)
      })
    ).toThrow('https_endpoint')
    expect(() => daemonConfig({ FIGMA_WORKER_SECRET: 'short' })).toThrow(
      'secret_required'
    )
    expect(() =>
      daemonConfig({
        FIGMA_WORKER_SECRET: 'x'.repeat(40),
        FIGMA_POLL_INTERVAL_MS: '1'
      })
    ).toThrow('invalid_worker_setting')
  })
  it('does not claim work until the persistent Figma profile is connected', async () => {
    const controller = new AbortController(),
      runOne = vi.fn(async () => ({ completed: 0 as const })),
      states: unknown[] = []
    await pollWorker(config, {
      signal: controller.signal,
      checkConnection: async () => ({ status: 'needs-auth' }),
      runOne,
      sleep: async () => {
        controller.abort()
      },
      log: () => {},
      onStatus: (s) => states.push(s)
    })
    expect(runOne).not.toHaveBeenCalled()
    expect(states).toContainEqual({
      status: 'needs_connection',
      connected: false
    })
  })
  it('polls one eligible job at a time and never logs private output', async () => {
    const controller = new AbortController(),
      runOne = vi.fn(async () => ({ completed: 1 as const })),
      log = vi.fn()
    await pollWorker(config, {
      signal: controller.signal,
      checkConnection: async () => ({ status: 'connected' }),
      runOne,
      sleep: async () => {
        controller.abort()
      },
      log
    })
    expect(runOne).toHaveBeenCalledTimes(1)
    expect(log.mock.calls).toEqual([
      [JSON.stringify({ event: 'figma_worker_poll', completed: 1 })]
    ])
  })
  it('rechecks connection after a failed worker without replaying a saved job id', async () => {
    const controller = new AbortController(),
      checkConnection = vi.fn(async () => ({ status: 'connected' })),
      runOne = vi.fn(async () => {
        throw Error('private credential must never be logged')
      }),
      log = vi.fn()
    let sleeps = 0
    await pollWorker(config, {
      signal: controller.signal,
      checkConnection,
      runOne,
      sleep: async () => {
        if (++sleeps === 2) controller.abort()
      },
      log
    })
    expect(checkConnection).toHaveBeenCalledTimes(2)
    expect(runOne).toHaveBeenCalledTimes(2)
    expect(JSON.stringify(log.mock.calls)).not.toContain('private credential')
  })
  it('does not spawn a new process after shutdown was requested', async () => {
    const controller = new AbortController()
    controller.abort()
    const spawnFn = vi.fn()
    await expect(
      runOneProcess(config, { signal: controller.signal, spawnFn })
    ).rejects.toThrow('worker_stopped')
    expect(spawnFn).not.toHaveBeenCalled()
  })
})
