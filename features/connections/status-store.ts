'use client'

import { useSyncExternalStore } from 'react'
import type { CampaignSyncAnswer } from '@/features/klaviyo-mirror/actions'
import type { ConnectionStatus } from './status-words'

/**
 * NAV-STATUS-001: the one copy of the connection status in a browser tab.
 * Every page draws its own top bar, so the last answer is kept here and the
 * marks do not blink on each navigation. Campaigns syncs through here too,
 * so its pull shows in the bar. Only the browser writes to it.
 */
export const statusUrl = '/api/v1/connections'

type Snapshot = { status: ConnectionStatus | null; syncing: boolean }
const empty: Snapshot = { status: null, syncing: false }
let snapshot = empty
let asked = 0
let running: Promise<CampaignSyncAnswer> | null = null
const listeners = new Set<() => void>()
const answered = new Set<(answer: CampaignSyncAnswer) => void>()

function set(next: Partial<Snapshot>) {
  snapshot = { ...snapshot, ...next }
  for (const listener of listeners) listener()
}

/** Reads the status again; only the newest question's answer counts. */
export async function askStatus() {
  const mine = ++asked
  let status: ConnectionStatus | null = null
  try {
    const response = await fetch(statusUrl, {
      cache: 'no-store',
      credentials: 'same-origin'
    })
    const body = response.ok ? await response.json() : null
    if (body?.data?.klaviyo) status = body.data as ConnectionStatus
  } catch {
    // Shown as unknown: never an old "active".
  }
  if (mine === asked) set({ status })
}

/** Pulls campaigns from Klaviyo; a second call joins the one running. */
export function syncKlaviyo(force: boolean): Promise<CampaignSyncAnswer> {
  running ??= pull(force).finally(() => {
    running = null
  })
  return running
}

async function pull(force: boolean) {
  set({ syncing: true })
  let answer: CampaignSyncAnswer
  try {
    const { syncKlaviyoCampaigns } =
      await import('@/features/klaviyo-mirror/actions')
    answer = await syncKlaviyoCampaigns({ force })
  } catch {
    answer = { state: 'failed', changed: 0, pulledAt: null }
  }
  for (const listener of answered) listener(answer)
  await askStatus()
  const { status } = snapshot
  set({
    syncing: false,
    // A pull that failed before it could be saved still shows as failed.
    ...(answer.state === 'failed' && status?.klaviyo.state === 'active'
      ? {
          status: {
            ...status,
            klaviyo: { ...status.klaviyo, state: 'sync_failed' as const }
          }
        }
      : {})
  })
  return answer
}

/** Hears every pull's answer, whoever started it. */
export function onSyncAnswer(listener: (answer: CampaignSyncAnswer) => void) {
  answered.add(listener)
  return () => {
    answered.delete(listener)
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function useConnectionStatus() {
  return useSyncExternalStore(
    subscribe,
    () => snapshot,
    () => empty
  )
}

/** For tests: a fresh tab. */
export function resetConnectionStatus() {
  snapshot = empty
  asked++
  running = null
}
