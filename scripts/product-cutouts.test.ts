// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  cutCommand,
  download,
  publicHost,
  testPicture,
  tryOut,
  maxPhotoBytes,
  modelAnswer,
  perRun,
  pngSize,
  publicPhotoUrl,
  run,
  work
} from './product-cutouts.mjs'

/**
 * IMG-CUT-001: the cut-out worker. It downloads only public https photos,
 * never follows a redirect, reports only the app's own failures, and its
 * logs carry counts only.
 */
const secret = 's'.repeat(40)
const base = 'https://app.test'
const open = async () => [{ address: '93.184.216.34', family: 4 }]
const job = (n: number) => ({
  job: `j${n}`,
  lease: `l${n}`,
  photo: `https://cdn.shop.example/p${n}.jpg`,
  upload: `https://db.test/upload/cut/c${n}.png?token=u${n}`
})
const png = (width: number, height: number) => {
  const b = Buffer.alloc(40)
  b.writeUInt32BE(0x89504e47, 0)
  b.writeUInt32BE(0x0d0a1a0a, 4)
  b.write('IHDR', 12, 'latin1')
  b.writeUInt32BE(width, 16)
  b.writeUInt32BE(height, 20)
  return b
}

afterEach(() => vi.unstubAllGlobals())

describe('which photos the worker downloads', () => {
  it('takes public https host names only', () => {
    expect(publicPhotoUrl('https://cdn.shop.example/a.jpg')).toBe(true)
    for (const bad of [
      'http://cdn.shop.example/a.jpg',
      'https://cdn.shop.example:8443/a.jpg',
      'https://user:pw@cdn.shop.example/a.jpg',
      'https://10.0.0.5/a.jpg',
      'https://169.254.169.254/latest',
      'https://[::1]/a.jpg',
      'https://localhost/a.jpg',
      'https://intranet/a.jpg',
      'https://db.internal/a.jpg',
      'file:///etc/passwd',
      'not a url'
    ])
      expect(publicPhotoUrl(bad), bad).toBe(false)
  })

  it('never follows a redirect, and takes a JPEG or PNG of a usable size', async () => {
    const body = (bytes: number) =>
      new Response(new Uint8Array(bytes), {
        headers: { 'content-type': 'image/jpeg' }
      })
    const fetcher = vi.fn(async () => body(10))
    const photo = await download(
      'https://cdn.shop.example/a.jpg',
      30_000,
      fetcher as unknown as typeof fetch,
      open
    )
    expect(photo.byteLength).toBe(10)
    expect((fetcher.mock.calls[0] as unknown[])[1]).toMatchObject({
      redirect: 'error'
    })

    const failing = (answer: () => Promise<Response>) =>
      download(
        'https://cdn.shop.example/a.jpg',
        30_000,
        answer as unknown as typeof fetch,
        open
      ).then(
        () => 'ok',
        (e: Error) => e.message
      )
    expect(
      await failing(async () => {
        throw new Error('redirect')
      })
    ).toBe('fetch_failed')
    expect(await failing(async () => new Response('', { status: 404 }))).toBe(
      'fetch_failed'
    )
    expect(
      await failing(
        async () =>
          new Response('<html>', { headers: { 'content-type': 'text/html' } })
      )
    ).toBe('not_a_photo')
    expect(
      await failing(
        async () =>
          new Response('x', {
            headers: {
              'content-type': 'image/png',
              'content-length': String(maxPhotoBytes + 1)
            }
          })
      )
    ).toBe('too_large')
    // A private address is never asked for at all.
    const never = vi.fn()
    await expect(
      download(
        'https://10.0.0.5/a.jpg',
        30_000,
        never as unknown as typeof fetch
      )
    ).rejects.toThrow('fetch_failed')
    expect(never).not.toHaveBeenCalled()
  })

  it('never downloads from a name that points at a private address', async () => {
    const at = (address: string, family = 4) =>
      publicHost('cdn.shop.example', async () => [
        { address: '93.184.216.34', family: 4 },
        { address, family }
      ])
    for (const address of [
      '10.1.2.3',
      '127.0.0.1',
      '169.254.169.254',
      '172.20.0.1',
      '192.168.1.1',
      '100.64.0.1'
    ])
      expect(await at(address), address).toBe(false)
    for (const address of ['::1', 'fd00::1', 'fe80::1', '::ffff:10.0.0.1'])
      expect(await at(address, 6), address).toBe(false)
    expect(await at('151.101.1.1')).toBe(true)
    expect(await at('2606:4700::1111', 6)).toBe(true)
    expect(await publicHost('cdn.shop.example', async () => [])).toBe(false)
    const never = vi.fn()
    await expect(
      download(
        'https://cdn.shop.example/a.jpg',
        30_000,
        never as unknown as typeof fetch,
        async () => [{ address: '10.0.0.5', family: 4 }]
      )
    ).rejects.toThrow('fetch_failed')
    expect(never).not.toHaveBeenCalled()
  })
})

describe('how the model is run', () => {
  const env = {
    PATH: '/usr/bin',
    HOME: '/home/runner',
    CRON_SECRET: secret,
    U2NET_HOME: '/opt/cutout-model',
    CUTOUT_PYTHON: '/opt/python/bin/python'
  }

  it('on the runner: another user, no network, and never the secret', () => {
    const command = cutCommand('/tmp/x/in', '/tmp/x/out.png', 61_500, {
      ...env,
      CUTOUT_SANDBOX: '1'
    })
    expect(command.file).toBe('sudo')
    const words = command.args.join(' ')
    expect(words).toContain('unshare --net setpriv --reuid=65534 --regid=65534')
    expect(words).toContain('env -i HOME=/nonexistent PATH=/usr/bin')
    expect(words).toContain(
      'timeout --signal=KILL 62 /opt/python/bin/python -I'
    )
    expect(words).toMatch(/cutout\.py \/tmp\/x\/in \/tmp\/x\/out\.png$/)
    expect(JSON.stringify(command)).not.toContain(secret)
    expect(command.env).toEqual({ PATH: '/usr/bin' })
  })

  it('elsewhere: plainly, still without the secret', () => {
    const command = cutCommand('/tmp/x/in', '/tmp/x/out.png', 60_000, env)
    expect(command.file).toBe('/opt/python/bin/python')
    expect(command.args[0]).toBe('-I')
    expect(JSON.stringify(command)).not.toContain(secret)
  })

  it('the try passes when the model ran, even with nothing to cut out', async () => {
    expect(pngSize(testPicture())).toEqual({ width: 320, height: 320 })
    expect(await tryOut(async () => ({}))).toBe(true)
    expect(
      await tryOut(async () => {
        throw new Error('no_subject')
      })
    ).toBe(true)
    expect(
      await tryOut(async () => {
        throw new Error('failed')
      })
    ).toBe(false)
  })
})

describe('what the model answered', () => {
  it('reads a PNG size from its own header', () => {
    expect(pngSize(png(374, 913))).toEqual({ width: 374, height: 913 })
    expect(pngSize(Buffer.from('not a png, just some words here'))).toBeNull()
  })

  it('takes the last line of JSON only', () => {
    expect(modelAnswer('noise\n{"ok": true, "width": 3}\n')).toEqual({
      ok: true,
      width: 3
    })
    expect(modelAnswer('no json')).toBeNull()
    expect(modelAnswer('"text"')).toBeNull()
  })
})

describe('one photo', () => {
  const tools = (over = {}) => ({
    download: vi.fn(async () => Buffer.from('photo')),
    cutOut: vi.fn(async () => ({
      image: png(400, 900),
      width: 400,
      height: 900
    })),
    upload: vi.fn(async () => {}),
    ...over
  })

  it('downloads, cuts out, uploads and reports the size', async () => {
    const t = tools()
    expect(await work(job(1), () => 100_000, t)).toEqual({
      job: 'j1',
      lease: 'l1',
      width: 400,
      height: 900,
      bytes: 40
    })
    expect((t.download.mock.calls[0] as unknown[])[0]).toBe(
      'https://cdn.shop.example/p1.jpg'
    )
    expect((t.upload.mock.calls[0] as unknown[])[0]).toBe(job(1).upload)
  })

  it('reports the failure, in the app’s own words only', async () => {
    const failed = async (over: object) => {
      const report = await work(job(1), () => 100_000, tools(over))
      return 'failure' in report ? report.failure : 'none'
    }
    expect(
      await failed({
        download: async () => {
          throw new Error('fetch_failed')
        }
      })
    ).toBe('fetch_failed')
    expect(
      await failed({
        cutOut: async () => {
          throw new Error('no_subject')
        }
      })
    ).toBe('no_subject')
    expect(
      await failed({
        cutOut: async () => {
          throw new Error('Traceback: /home/runner/secret-path')
        }
      })
    ).toBe('failed')
    expect(
      await failed({
        upload: async () => {
          throw new Error('403 from https://db.test/upload?token=u1')
        }
      })
    ).toBe('upload_failed')
  })
})

describe('a run', () => {
  function app(jobs: ReturnType<typeof job>[], recorded = true) {
    const calls: { method: string; body?: unknown; auth: string | null }[] = []
    const queue = [...jobs]
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: RequestInit = {}) => {
        expect(url).toBe(`${base}/api/internal/cutouts`)
        expect(init.redirect).toBe('error')
        const method = init.method ?? 'GET'
        calls.push({
          method,
          body: init.body ? JSON.parse(String(init.body)) : undefined,
          auth: new Headers(init.headers).get('authorization')
        })
        if (method === 'GET') {
          const next = queue.shift()
          return Response.json({ jobs: next ? [next] : [] })
        }
        return recorded
          ? Response.json({ ok: true })
          : Response.json({ error: 'no' }, { status: 500 })
      })
    )
    return calls
  }
  const tools = {
    download: async () => Buffer.from('photo'),
    cutOut: async (photo: Buffer) => {
      void photo
      return { image: png(400, 900), width: 400, height: 900 }
    },
    upload: async () => {}
  }

  it('works one photo at a time until none is left, and logs counts only', async () => {
    const calls = app([job(1), job(2)])
    const lines: string[] = []
    const counts = await run({
      base,
      secret,
      log: (l) => lines.push(l),
      tools: {
        ...tools,
        cutOut: vi
          .fn()
          .mockResolvedValueOnce({
            image: png(400, 900),
            width: 400,
            height: 900
          })
          .mockRejectedValueOnce(new Error('no_subject'))
      }
    })
    expect(counts).toEqual({ done: 1, failed: 1, lost: 0 })
    expect(calls.map((c) => c.method)).toEqual([
      'GET',
      'POST',
      'GET',
      'POST',
      'GET'
    ])
    expect(calls.every((c) => c.auth === `Bearer ${secret}`)).toBe(true)
    expect(calls[3]!.body).toEqual({
      job: 'j2',
      lease: 'l2',
      failure: 'no_subject'
    })
    expect(lines).toEqual([
      'Cut-outs made: 1. Not cut out: 1. Not recorded: 0.'
    ])
    expect(lines.join(' ')).not.toMatch(/https?:|token|cdn\.shop/)
  })

  it('counts a report the app did not record as lost', async () => {
    app([job(1)], false)
    const counts = await run({ base, secret, log: () => {}, tools })
    expect(counts).toEqual({ done: 0, failed: 0, lost: 1 })
  })

  it('stops at its limit of photos a run', async () => {
    app(Array.from({ length: perRun + 5 }, (_, n) => job(n)))
    const counts = await run({ base, secret, log: () => {}, tools })
    expect(counts.done).toBe(perRun)
  })
})
