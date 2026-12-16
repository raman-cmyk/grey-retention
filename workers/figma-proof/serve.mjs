import { resolve } from 'node:path'
import { runBrandDesign } from './brand-workflow.mjs'
import { exportNativeJob } from './export-job.mjs'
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
async function call(init = {}) {
  const r = await fetch(path, {
    ...init,
    redirect: 'error',
    headers: {
      authorization: 'Bearer ' + secret.trim(),
      'content-type': 'application/json'
    },
    signal: AbortSignal.timeout(120000)
  })
  if (!r.ok) throw new Error('gros_worker_http_' + r.status)
  return r.json()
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
  } catch (error) {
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
  } finally {
    clearInterval(timer)
  }
} else console.log(JSON.stringify({ completed: 0 }))
