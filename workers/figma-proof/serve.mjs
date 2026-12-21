import { resolve } from 'node:path'
import { runBrandDesign } from './brand-workflow.mjs'
import { exportNativeJob } from './export-job.mjs'
import { runMeasuredClone } from './clone-workflow.mjs'
import { finishMeasuredCloneExport } from './clone-export-workflow.mjs'
const base = new URL(
    process.env.GROS_APP_URL ?? 'https://grey-retention-app.vercel.app'
  ),
  secret = process.env.FIGMA_WORKER_SECRET ?? process.env.CRON_SECRET
if (
  base.protocol !== 'https:' ||
  base.username ||
  base.password ||
  !secret ||
  secret.trim().length < 32
)
  throw new Error('Trusted HTTPS GROS endpoint and worker secret required')
const path = new URL('/api/internal/figma', base),
  directory = resolve(process.env.FIGMA_PROOF_STATE_DIR ?? '.audit/figma-proof')
if (process.env.FIGMA_TARGET_JOB) {
  if (
    !/^[a-f0-9]{8}-[a-f0-9]{4}-[1-8][a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i.test(
      process.env.FIGMA_TARGET_JOB
    )
  )
    throw Error('invalid_worker_target_job')
  path.searchParams.set('job', process.env.FIGMA_TARGET_JOB)
}
async function call(init = {}, endpoint = path) {
  const r = await fetch(endpoint, {
    ...init,
    redirect: 'error',
    headers: {
      authorization: 'Bearer ' + secret.trim(),
      'content-type': 'application/json'
    },
    signal: AbortSignal.timeout(300000)
  })
  const data = await r.json()
  if (!r.ok)
    throw new Error(
      typeof data.error === 'string' &&
        /^clone_[a-zA-Z0-9:_-]+$/.test(data.error)
        ? data.error
        : 'gros_worker_http_' + r.status
    )
  return data
}
const { job } = await call()
if (job) {
  const packet = { ...job.request, jobId: job.id }
  if (
    packet.workspace?.tenantId !== job.tenant_id ||
    packet.archive?.tenantId !== job.tenant_id
  )
    throw new Error('wrong_brand_packet')
  const timer = setInterval(
    () =>
      call({
        method: 'POST',
        body: JSON.stringify({
          job: job.id,
          lease: job.lease_token,
          heartbeat: true
        })
      }).catch(() => {}),
    45000
  )
  try {
    if (job.request.cloneV2 === true) {
      const cloneCall = (body) =>
          call(
            {
              method: 'POST',
              body: JSON.stringify({
                ...body,
                job: job.id,
                lease: job.lease_token
              })
            },
            new URL('/api/internal/figma/clone', base)
          ),
        uploadArtwork = (artifact) =>
          call({
            method: 'POST',
            body: JSON.stringify({
              artifact: { job: job.id, lease: job.lease_token, ...artifact }
            })
          }),
        output = await runMeasuredClone({
          directory,
          job,
          call: cloneCall,
          finishExport: (input) =>
            finishMeasuredCloneExport({ ...input, uploadArtwork })
        })
      if (output.status === 'ready') {
        const { status, ...result } = output
        void status
        await call({
          method: 'POST',
          body: JSON.stringify({
            job: job.id,
            lease: job.lease_token,
            outcome: 'ready',
            ...result
          })
        })
      } else if (output.status !== 'flagged')
        throw Error('clone_workflow_incomplete')
      console.log(JSON.stringify({ completed: 1 }))
    } else {
      const result = await runBrandDesign(directory, packet)
      const output = await exportNativeJob(
        directory,
        packet,
        result,
        undefined,
        (artifact) =>
          call({
            method: 'POST',
            body: JSON.stringify({
              artifact: { job: job.id, lease: job.lease_token, ...artifact }
            })
          })
      )
      await call({
        method: 'POST',
        body: JSON.stringify({
          job: job.id,
          lease: job.lease_token,
          outcome: 'ready',
          ...output
        })
      })
      console.log(JSON.stringify({ completed: 1 }))
    }
  } catch (error) {
    if (
      error instanceof Error &&
      /^clone_budget_paused:[0-9]+:[0-9]+$/.test(error.message)
    ) {
      console.log(JSON.stringify({ completed: 0, paused: true }))
    } else {
      // Unknown writes are retained for reconciliation; do not retry a new design.
      await call({
        method: 'POST',
        body: JSON.stringify({
          job: job.id,
          lease: job.lease_token,
          outcome: 'unknown',
          error:
            'The worker stopped. Inspect its private receipts before retrying.'
        })
      }).catch(() => {})
      throw error
    }
  } finally {
    clearInterval(timer)
  }
} else console.log(JSON.stringify({ completed: 0 }))
