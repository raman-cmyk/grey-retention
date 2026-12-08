/**
 * IMG-CUT-001: the product cut-out worker (owner pick #4). A server
 * function cannot run an image model, so this script does, on a scheduled
 * GitHub Actions runner (.github/workflows/product-cutouts.yml): it asks
 * the live app for product photos to cut out (`/api/internal/cutouts`,
 * with CRON_SECRET), downloads each photo from the store's own address,
 * removes its background with an open model on this machine
 * (scripts/cutout.py: rembg, no paid service, nothing sent anywhere),
 * uploads the PNG through the cut-out's signed link and reports the result.
 *
 * The photo is a stranger's file: it is downloaded with no redirect, from
 * a public https host name only (whose addresses are public), at most
 * 20 MB, and on the runner (CUTOUT_SANDBOX=1) the model runs as another
 * user with no network, so it can neither read this process's secret nor
 * send anything anywhere. The repository is public,
 * so its logs are: it prints counts only, never a job, an address, a link
 * or the secret.
 *
 * APP_URL=https://… CRON_SECRET=… node scripts/product-cutouts.mjs
 */
import { execFile } from 'node:child_process'
import { lookup } from 'node:dns/promises'
import { chmod, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { BlockList } from 'node:net'
import { deflateSync } from 'node:zlib'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

/** Photos cut out per run at most, and the run's time (the job has 25 minutes). */
export const perRun = 40
export const runBudgetMs = 15 * 60_000
/** A job's lease (`claim_platform_job`); its report must arrive inside it. */
export const leaseMs = 120_000
/** Time kept at the end of the lease for the upload and the report. */
const reportMs = 25_000
export const maxPhotoBytes = 20 * 1024 * 1024
export const maxCutoutBytes = 8 * 1024 * 1024
const path = '/api/internal/cutouts'
/** What the worker may report (the app's own list). */
export const failures = new Set([
  'fetch_failed',
  'not_a_photo',
  'too_large',
  'no_subject',
  'failed',
  'upload_failed'
])

async function call(base, secret, init = {}, ms = 30_000) {
  const response = await fetch(`${base}${path}`, {
    ...init,
    // The secret goes to the app only, never on through a redirect.
    redirect: 'error',
    signal: AbortSignal.timeout(ms),
    headers: {
      authorization: `Bearer ${secret}`,
      'content-type': 'application/json',
      ...init.headers
    }
  })
  if (!response.ok) throw new Error(`The app answered ${response.status}.`)
  return response.json()
}

/**
 * A photo's address this worker downloads: https on the standard port, no
 * name or password, a host name with a dot whose last label is letters
 * (never an IP address, localhost or a single-label internal name).
 */
export function publicPhotoUrl(value) {
  let url
  try {
    url = new URL(value)
  } catch {
    return false
  }
  return (
    url.protocol === 'https:' &&
    url.port === '' &&
    url.username === '' &&
    url.password === '' &&
    /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,24}$/i.test(
      url.hostname
    ) &&
    !/\.(?:local|internal|localhost|lan|home|corp)$/i.test(url.hostname)
  )
}

const closed = new BlockList()
for (const [net, bits] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 3]
])
  closed.addSubnet(net, bits, 'ipv4')
for (const [net, bits] of [
  ['::', 127],
  ['64:ff9b::', 96],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8]
])
  closed.addSubnet(net, bits, 'ipv6')

/** True when every address of the host is a public one. */
export async function publicHost(host, resolve = lookup) {
  try {
    const found = await resolve(host, { all: true })
    return (
      found.length > 0 &&
      found.every(({ address, family }) => {
        const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)
        return mapped
          ? !closed.check(mapped[1], 'ipv4')
          : !closed.check(address, family === 6 ? 'ipv6' : 'ipv4')
      })
    )
  } catch {
    return false
  }
}

/** Downloads the store's photo: no redirect, a JPEG or PNG, at most 20 MB. */
export async function download(url, ms, fetcher = fetch, resolve = lookup) {
  if (!publicPhotoUrl(url) || ms < 1_000) throw new Error('fetch_failed')
  if (!(await publicHost(new URL(url).hostname, resolve)))
    throw new Error('fetch_failed')
  let response
  try {
    response = await fetcher(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(Math.min(30_000, ms)),
      headers: { accept: 'image/jpeg,image/png' }
    })
  } catch {
    throw new Error('fetch_failed')
  }
  if (!response.ok || !response.body) throw new Error('fetch_failed')
  const type = (response.headers.get('content-type') ?? '').toLowerCase()
  if (!/^image\/(?:jpeg|png)\b/.test(type)) throw new Error('not_a_photo')
  if (Number(response.headers.get('content-length') ?? 0) > maxPhotoBytes)
    throw new Error('too_large')
  const chunks = []
  let size = 0
  try {
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > maxPhotoBytes) throw new Error('too_large')
      chunks.push(chunk)
    }
  } catch (error) {
    throw new Error(
      error?.message === 'too_large' ? 'too_large' : 'fetch_failed'
    )
  }
  if (!size) throw new Error('fetch_failed')
  return Buffer.concat(chunks)
}

/** A PNG's own size, from its header; null when it is not a PNG. */
export function pngSize(image) {
  if (
    image.byteLength < 24 ||
    image.readUInt32BE(0) !== 0x89504e47 ||
    image.readUInt32BE(4) !== 0x0d0a1a0a ||
    image.toString('latin1', 12, 16) !== 'IHDR'
  )
    return null
  return { width: image.readUInt32BE(16), height: image.readUInt32BE(20) }
}

/** The model's one line of JSON (its last line), or null. */
export function modelAnswer(stdout) {
  const line = String(stdout).trim().split('\n').at(-1) ?? ''
  try {
    const value = JSON.parse(line)
    return value && typeof value === 'object' ? value : null
  } catch {
    return null
  }
}

const helper = join(dirname(fileURLToPath(import.meta.url)), 'cutout.py')

/**
 * The command that runs scripts/cutout.py. The model reads a stranger's
 * file, so with `sandbox` (the runner: CUTOUT_SANDBOX=1) it runs as the
 * user `nobody` in its own network space: it cannot read this process's
 * memory or environment (the secret), and it reaches no network. Its
 * environment is only what is named here.
 */
export function cutCommand(input, output, ms, env = process.env) {
  const python = env.CUTOUT_PYTHON || 'python3'
  // On the runner the script is copied where the model's user can read it.
  const run = [python, '-I', env.CUTOUT_HELPER || helper, input, output]
  const names = ['PATH', 'U2NET_HOME', 'NUMBA_CACHE_DIR', 'OMP_NUM_THREADS']
  const kept = Object.fromEntries(
    names.filter((name) => env[name]).map((name) => [name, env[name]])
  )
  if (env.CUTOUT_SANDBOX !== '1')
    return {
      file: run[0],
      args: run.slice(1),
      env: { ...kept, ...(env.HOME ? { HOME: env.HOME } : {}) }
    }
  return {
    file: 'sudo',
    args: [
      '-n',
      'unshare',
      '--net',
      'setpriv',
      '--reuid=65534',
      '--regid=65534',
      '--clear-groups',
      'env',
      '-i',
      'HOME=/nonexistent',
      ...Object.entries(kept).map(([name, value]) => `${name}=${value}`),
      // Killing sudo does not reach the model: it has its own limit.
      'timeout',
      '--signal=KILL',
      String(Math.ceil(ms / 1000)),
      ...run
    ],
    env: env.PATH ? { PATH: env.PATH } : {}
  }
}

/**
 * Cuts one photo out with scripts/cutout.py in its own process (see
 * `cutCommand`). Resolves to the PNG, or throws its failure.
 */
export async function cutOut(photo, ms, env = process.env) {
  if (ms < 5_000) throw new Error('failed')
  // The model's user must reach the folder: /tmp, never a home folder.
  const dir = await mkdtemp(
    join(env.CUTOUT_SANDBOX === '1' ? '/tmp' : tmpdir(), 'cutout-')
  )
  try {
    const input = join(dir, 'in')
    const output = join(dir, 'out.png')
    await writeFile(input, photo, { mode: 0o644 })
    // The model's user reads the photo and writes its one result here.
    if (env.CUTOUT_SANDBOX === '1') await chmod(dir, 0o777)
    const command = cutCommand(input, output, ms, env)
    const stdout = await new Promise((resolve, reject) =>
      execFile(
        command.file,
        command.args,
        {
          timeout: ms + 2_000,
          killSignal: 'SIGKILL',
          maxBuffer: 1_000_000,
          env: command.env
        },
        (error, out, err) => {
          // Only the try (a test picture, no secret) says why it failed.
          if (error && env.CUTOUT_TRY === '1')
            console.error(
              String(err).slice(-2000) || String(error.message).slice(0, 2000)
            )
          return error ? reject(new Error('failed')) : resolve(out)
        }
      )
    )
    const answer = modelAnswer(stdout)
    if (!answer) throw new Error('failed')
    if (answer.ok !== true)
      throw new Error(failures.has(answer.failure) ? answer.failure : 'failed')
    const image = await readFile(output)
    const size = pngSize(image)
    if (!size || size.width !== answer.width || size.height !== answer.height)
      throw new Error('failed')
    // The same photo gives the same file: never tried again.
    if (image.byteLength > maxCutoutBytes) throw new Error('too_large')
    return { image, ...size }
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {})
  }
}

/** Uploads one cut-out through its signed link (the bucket takes PNG only). */
async function upload(url, image, ms) {
  if (!/^https:\/\//.test(url) || ms < 1_000) throw new Error('upload_failed')
  let response
  try {
    response = await fetch(url, {
      method: 'PUT',
      body: image,
      redirect: 'error',
      signal: AbortSignal.timeout(Math.min(60_000, ms)),
      headers: { 'content-type': 'image/png', 'x-upsert': 'true' }
    })
  } catch {
    throw new Error('upload_failed')
  }
  if (!response.ok) throw new Error('upload_failed')
}

/** One photo inside its lease: the report for the app. */
export async function work(job, leaseLeft, tools = {}) {
  const at = { job: job.job, lease: job.lease }
  const fail = (error, fallback) => {
    const reason = String(error?.message ?? '')
    return { ...at, failure: failures.has(reason) ? reason : fallback }
  }
  let cut
  try {
    const photo = await (tools.download ?? download)(
      job.photo,
      leaseLeft() - reportMs
    )
    cut = await (tools.cutOut ?? cutOut)(photo, leaseLeft() - reportMs)
  } catch (error) {
    return fail(error, 'failed')
  }
  try {
    await (tools.upload ?? upload)(job.upload, cut.image, leaseLeft() - 15_000)
  } catch (error) {
    return fail(error, 'upload_failed')
  }
  return {
    ...at,
    width: cut.width,
    height: cut.height,
    bytes: cut.image.byteLength
  }
}

/**
 * One run: one photo at a time until none is left (at most `perRun`,
 * `runBudgetMs`). A cut-out counts only when the app recorded it; a report
 * that did not arrive leaves the job to its lease.
 */
export async function run({
  base,
  secret,
  log = console.log,
  now = Date.now,
  tools
}) {
  const counts = { done: 0, failed: 0, lost: 0 }
  const until = now() + runBudgetMs
  try {
    for (let n = 0; n < perRun && now() < until; n++) {
      // The lease starts when the app claims, before its answer arrives.
      const claimed = now()
      const answer = await call(base, secret)
      const jobs = Array.isArray(answer?.jobs) ? answer.jobs : []
      if (!jobs.length) break
      for (const job of jobs) {
        const report = await work(job, () => leaseMs - (now() - claimed), tools)
        const left = leaseMs - (now() - claimed)
        // A report after the lease would be refused: the job is retried.
        const recorded =
          left < 2_000
            ? null
            : await call(
                base,
                secret,
                { method: 'POST', body: JSON.stringify(report) },
                Math.min(30_000, left)
              ).catch(() => null)
        if (!recorded) counts.lost++
        else if ('failure' in report || recorded.made === false) counts.failed++
        else counts.done++
      }
    }
  } finally {
    log(
      `Cut-outs made: ${counts.done}. Not cut out: ${counts.failed}. Not recorded: ${counts.lost}.`
    )
  }
  return counts
}

/** A plain test picture: a dark box on a light ground, as a PNG. */
export function testPicture(side = 320) {
  const crcs = Array.from({ length: 256 }, (_, n) => {
    let c = n
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    return c >>> 0
  })
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
    let c = 0xffffffff
    for (const byte of body) c = crcs[(c ^ byte) & 0xff] ^ (c >>> 8)
    const out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0)
    body.copy(out, 4)
    out.writeUInt32BE((c ^ 0xffffffff) >>> 0, body.length + 4)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(side, 0)
  header.writeUInt32BE(side, 4)
  header.set([8, 2, 0, 0, 0], 8)
  const rows = Buffer.alloc(side * (side * 3 + 1))
  for (let y = 0; y < side; y++)
    for (let x = 0; x < side; x++) {
      const inside =
        x > side * 0.35 && x < side * 0.65 && y > side * 0.2 && y < side * 0.8
      rows.set(
        inside ? [32, 72, 56] : [232, 228, 220],
        y * (side * 3 + 1) + 1 + x * 3
      )
    }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

/**
 * `--try`: the model cuts a test picture out exactly as a run would (no
 * secret needed). It passes when the model ran: a cut-out, or its own
 * answer that the picture has no product. Anything else stops the job
 * before a photo is taken from the queue.
 */
export async function tryOut(cut = cutOut) {
  try {
    await cut(testPicture(), 240_000, { ...process.env, CUTOUT_TRY: '1' })
    return true
  } catch (error) {
    return error?.message === 'no_subject'
  }
}

if (
  import.meta.url === pathToFileURL(process.argv[1] ?? '').href &&
  process.argv[2] === '--try'
) {
  const ran = await tryOut()
  console.log(
    ran ? 'The cut-out model runs.' : 'The cut-out model did not run.'
  )
  process.exit(ran ? 0 : 1)
} else if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const base = (process.env.APP_URL ?? '').replace(/\/+$/, '')
  // CI-005: a pasted secret's line breaks are not part of it.
  const secret = (process.env.CRON_SECRET ?? '').replace(/[\r\n]/g, '').trim()
  if (!/^https?:\/\//.test(base) || secret.length < 32) {
    console.error('Set APP_URL and CRON_SECRET (see the script header).')
    process.exit(1)
  }
  try {
    await run({ base, secret })
  } catch (error) {
    // Never the secret, even inside an error's words.
    const words = String(error?.message ?? error)
      .split(secret)
      .join('[secret]')
      .slice(0, 300)
    console.error(`Cut-out run stopped: ${words}`)
    process.exitCode = 1
  }
}
