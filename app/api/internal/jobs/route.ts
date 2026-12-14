import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import {
  cronAuthorized,
  localFixtureDispatch,
  scheduledDispatchAllowed
} from '@/features/cron/gate'
import { runScheduledJobs } from '@/features/cron/scheduler'
import { logger } from '@/lib/logger'
import { createServiceClient } from '@/lib/supabase/service'
import { runFixtureJobs } from '@/features/integrations/worker'
import { runInboxStep } from '@/features/inbox/step'
import { runObserverRequests } from '@/features/inbox/observer-requests'
import { runStrategyRuns } from '@/features/strategy/worker'
import { onboardedStrategyData } from '@/features/onboarding/strategy-data'
import { runEmailBuilds } from '@/features/email-build/worker'
import { draftPusherFor } from '@/features/klaviyo-push/live'
import { sendNoticeEmails } from '@/features/notifications/email'
import { notificationMailer } from '@/lib/providers/notification-email'
import {
  photoCheckStep,
  runPhotoChecks
} from '@/features/popups/photo-check-worker'

/** Time the sweep gives to plan steps before the workspace jobs. */
const planBudgetMs = 5_000
const emailBudgetMs = 5_000
/** The photo checks' one wave (POP-FIX-105) and the latest it may end. */
const photoBudgetMs = 20_000
const photoLatestMs = 40_000
/** A live push inside this route takes at most this long (PSH-001)... */
const cronPushBudgetMs = 25_000
/**
 * ...its requests end inside this window from the email step's start
 * (whatever the inbox and plan steps took), and none starts past this
 * point of the route's minute. Making an unsafe A/B draft safe runs past
 * it untimed (a few 6 s requests); a run the platform stops at 60 s is a
 * lost answer, which the push already handles.
 */
const cronPushWindowMs = 25_000
const cronPushLatestMs = 45_000
/** The scheduled jobs are left for the next run once this much has gone. */
const schedulerLatestMs = 50_000
import { scheduleLimits } from '@/features/cron/scheduler'
export const runtime = 'nodejs'
export const maxDuration = 60
const noStore = { 'cache-control': 'no-store' }

/**
 * Scheduled sweep: Vercel cron and the GitHub Actions schedule call this with
 * `Authorization: Bearer <CRON_SECRET>`. It first reads the Inspiration inbox
 * once (INB-001: Gmail when `INBOX_IMAP_USER` and `INBOX_IMAP_APP_PASSWORD`
 * are set, otherwise the sample inbox), keeps the images of new emails
 * (INB-002), at most 18 seconds together, then hands brand requests to
 * Grey Observer through its Sheet (GROS-INS-002, at most 8 seconds, only
 * with `OBSERVER_SOURCE=sheet`), then runs due
 * jobs for every active workspace in bounded batches through the fixture
 * adapters only, in what is left of the 40-second budget. The inbox does
 * not depend on `ADAPTER_MODE`; the workspace jobs do.
 */
export async function GET(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json(
      { error: 'Unauthorized' },
      { status: 401, headers: noStore }
    )
  const db = createServiceClient()
  if (!db)
    return NextResponse.json(
      { error: 'Server configuration unavailable' },
      { status: 503, headers: noStore }
    )
  const started = Date.now()
  // Never throws and never waits more than 18 s: an inbox problem is
  // reported and the sweep goes on.
  const inbox = await runInboxStep(db)
  // GROS-INS-002: brands workspaces asked to follow, handed to Grey Observer
  // (at most 8 s; counts only in the answer).
  const requests = await runObserverRequests(db)
  // "Plan next 15 days" steps (STR-003 part 2): the code-only path (no AI
  // call, nothing metered), at most 5 s of this sweep; a failure stays
  // queued for the next run.
  // The workspace's own store once onboarding has read enough of it
  // (ONB-057), else the sample store.
  const plans = await runStrategyRuns(db, {
    data: onboardedStrategyData(db),
    deadline: Date.now() + planBudgetMs
  }).catch((error) => {
    logger.error('Plan steps could not run', {
      code: (error as { code?: string }).code ?? 'plan_step_error'
    })
    return { ran: 0 }
  })
  // "Create email" steps (EML-004 part 2, REL-081): the saved steps of the
  // code-only build (furthest first) and the draft push (the fake one
  // unless the owner's write switch, KLAVIYO_DRAFT_PUSH=live with
  // KLAVIYO_MODE=live, is on: PSH-001), claimed for at most 5 s, each live
  // push at most 25 s, its requests inside 25 s from this step's start and
  // none started past 45 s into the route (making an unsafe A/B draft safe
  // may add a few 6 s requests); a failure stays queued for the next run.
  const emailStart = Date.now()
  const emails = await runEmailBuilds(db, {
    deadline: emailStart + emailBudgetMs,
    // The sweep has seconds, not a whole agent step: it builds with code
    // only; the owner's click runs the agents (REL-AI part 2).
    agents: null,
    pusher: draftPusherFor(db, {
      budgetMs: cronPushBudgetMs,
      deadline: Math.min(
        emailStart + cronPushWindowMs,
        started + cronPushLatestMs
      )
    })
  }).catch((error) => {
    logger.error('Email build steps could not run', {
      code: (error as { code?: string }).code ?? 'email_build_error'
    })
    return { ran: 0 }
  })
  // POP-FIX-105: one wave of one-time photo checks, after the owner's plans,
  // emails and draft pushes and only when a whole wave fits (each model call
  // capped at 10 s, the wave at 20 s, none past 40 s into the route). The
  // photo-check route does the bulk; never throws.
  const photoStart = Date.now()
  const photos = await runPhotoChecks(db, {
    deadline: Math.min(photoStart + photoBudgetMs, started + photoLatestMs),
    maxPhotos: photoCheckStep.concurrency
  }).catch(() => ({ state: 'failed' as const, code: 'photo_check_error' }))
  if (!scheduledDispatchAllowed(process.env.ADAPTER_MODE))
    return NextResponse.json(
      {
        error: 'Scheduled jobs run only with sample providers in this build.',
        inbox,
        requests,
        photos,
        plans,
        emails
      },
      { status: 503, headers: noStore }
    )
  // PICK-107: notification emails, where the owner turned them on, behind
  // the same dispatch gate as the workspace jobs. The
  // mailer is the fake one (nothing is sent); each notice is claimed once.
  const notices = await sendNoticeEmails(db, notificationMailer()).catch(
    (error) => {
      logger.error('Notification emails could not run', {
        code: (error as { code?: string }).code ?? 'notice_email_error'
      })
      return { sent: 0 }
    }
  )
  if (Date.now() - started > schedulerLatestMs) {
    logger.warn('Scheduled jobs left for the next run', {
      code: 'sweep_out_of_time'
    })
    return NextResponse.json(
      {
        live: false,
        skipped: 'out_of_time',
        inbox,
        requests,
        photos,
        plans,
        emails,
        notices
      },
      { headers: noStore }
    )
  }
  try {
    const run = await runScheduledJobs(db, {
      limits: {
        budgetMs: Math.max(
          5_000,
          scheduleLimits.budgetMs - (Date.now() - started)
        )
      }
    })
    logger.info('Scheduled job run finished', run)
    return NextResponse.json(
      { live: false, ...run, inbox, requests, photos, plans, emails, notices },
      { headers: noStore }
    )
  } catch (error) {
    logger.error('Scheduled job run could not start', {
      code: (error as { code?: string }).code ?? 'scheduler_error'
    })
    return NextResponse.json(
      { error: 'Scheduled run failed; queued work stays for the next run.' },
      { status: 500, headers: noStore }
    )
  }
}

/** Loopback-only fixture dispatch for one workspace (local tests). */
export async function POST(request: NextRequest) {
  if (
    !cronAuthorized(
      request.headers.get('authorization'),
      process.env.CRON_SECRET
    )
  )
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
  if (
    !localFixtureDispatch(
      process.env.ADAPTER_MODE,
      process.env.NEXT_PUBLIC_SUPABASE_URL
    )
  )
    return NextResponse.json(
      { error: 'Only explicit loopback fixture dispatch is available.' },
      { status: 503 }
    )
  try {
    const reader = request.body?.getReader()
    if (!reader)
      return NextResponse.json({ error: 'Body required' }, { status: 400 })
    let bytes = 0,
      text = ''
    const decoder = new TextDecoder()
    while (true) {
      const chunk = await reader.read()
      if (chunk.done) break
      bytes += chunk.value.byteLength
      if (bytes > 2048) {
        await reader.cancel()
        return NextResponse.json({ error: 'Body too large' }, { status: 413 })
      }
      text += decoder.decode(chunk.value, { stream: true })
    }
    text += decoder.decode()
    const input = z
      .object({
        tenantId: z.uuid(),
        limit: z.number().int().min(1).max(4).default(4)
      })
      .strict()
      .safeParse(JSON.parse(text))
    if (!input.success)
      return NextResponse.json(
        { error: 'Validated tenant and bounded limit required' },
        { status: 400 }
      )
    const db = createServiceClient()
    if (!db)
      return NextResponse.json(
        { error: 'Local service configuration unavailable' },
        { status: 503 }
      )
    const processed = await runFixtureJobs(
      db,
      input.data.tenantId,
      input.data.limit
    )
    return NextResponse.json({ synthetic: true, processed, live: false })
  } catch {
    return NextResponse.json(
      { error: 'Fixture dispatch failed; inspect sanitized job diagnostics.' },
      { status: 400 }
    )
  }
}
