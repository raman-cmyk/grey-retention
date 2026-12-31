// POP-001: a local test storefront (http://localhost:4100) and popup API (4200)
// using the real loader, handlers, compiler, brand generator and payload
// builder with an in-memory stand-in for the database commands. Local
// validation only; never a live store. Run:
//   node --experimental-transform-types --conditions=react-server \
//     --import ./scripts/ts-register.mjs scripts/popup-storefront.mts
//   node scripts/test-popup-storefront.mjs   (in another shell)
// Local test storefront + GROS popup API using the real loader, handlers,
// compiler, brand generator and payload builder with an in-memory database
// that mirrors the SQL commands' rules. Local validation only.
import http from 'node:http'
import { randomUUID } from 'node:crypto'
const R = new URL('../features/popups/', import.meta.url).href
const { popupLoader } = await import(R + 'loader.ts')
const { groupParam, popupConfig, popupEvent, popupSignup, corsHeaders } =
  await import(R + 'public.ts')
// A subscriber that keeps sign-ups in the harness (the real one reaches the
// Klaviyo client, whose TypeScript the plain Node loader cannot strip).
const fakeSubscriber = {
  subscribe: async () => ({
    state: 'held' as const,
    detail: 'Kept in the test storefront; nothing was sent.'
  })
}
const { compileTemplate, suggestSchema } = await import(R + 'compile.ts')
const { generateContent, suggestedQuestions } = await import(
  R + 'brand-values.ts'
)
const { publishPayload, publishBlockers } = await import(R + 'build.ts')
const { nineCardHtml, nineCardCss } = await import(R + 'samples/nine-card.ts')
const { splitStyles } = await import(R + 'samples/split.ts')
const library = await import(R + 'samples/library.ts')
const libraryStyles = [...splitStyles, ...library.libraryStyles]

const schema = suggestSchema(
  compileTemplate({ html: nineCardHtml, css: nineCardCss }).compiled
)
schema.colors = schema.colors.filter(
  (c: { literal: string }) => c.literal !== '#000000'
)
const template = compileTemplate({
  html: nineCardHtml,
  css: nineCardCss,
  schema
}).compiled

const brand = {
  brandName: 'Field & Co',
  domain: 'fieldco.example.com',
  logo: null,
  colors: ['#f6f2ea', '#1f5130', '#14201a'],
  fonts: [],
  photos: [],
  codes: [
    {
      id: '00000000-0000-4000-8000-00000000c010',
      code: 'WELCOME10',
      percent: 10
    }
  ],
  maxDiscountPercent: 15,
  lists: [{ id: 'NEWS', name: 'Newsletter', optIn: 'double' as const }]
}
const made = generateContent(template, brand)
const content = {
  ...made.content,
  values: {
    ...made.content.values,
    privacyUrl: 'https://fieldco.example.com/privacy'
  },
  origins: ['http://localhost:4100'],
  // The owner's own delay: automatic display waits 8 to 10 seconds.
  display: {
    ...made.content.display,
    mode: 'manual' as const,
    delaySeconds: 1
  },
  success: { showCode: true }
}
const blockers = publishBlockers(
  template,
  content,
  new Set(brand.codes.map((c) => c.id))
)
if (blockers.length) throw new Error(JSON.stringify(blockers))
const goodPayload = publishPayload(template, content, brand.brandName)
// First-party data: the same style with three questions before the sign-up.
const askPayload = publishPayload(
  template,
  { ...content, questions: suggestedQuestions(brand.brandName) },
  brand.brandName
)
const smsPayload = publishPayload(
  template,
  { ...content, sms: { enabled: true } },
  brand.brandName
)
// A hostile payload, as if stored by a bad actor: handlers, links, a form.
const hostile = {
  ...goodPayload,
  markup:
    '<div class="gros-root" data-picks="0"><div class="gros-dialog" role="dialog"><h2>Hostile</h2>' +
    '<img src="x" onerror="parent.document.body.dataset.pwned=1;top.location=\'https://evil.example.com\'">' +
    '<a id="top" href="https://evil.example.com" target="_top">top</a>' +
    '<form action="https://evil.example.com"><input name="q" value="1"><button id="go">go</button></form>' +
    '<iframe src="https://evil.example.com"></iframe></div></div>'
}

type Row = {
  status: string
  payload: typeof goodPayload
  tenant: string
  id: string
  revision: number
}
const popups = new Map<string, Row>([
  [
    'gp_' + 'a'.repeat(32),
    {
      status: 'published',
      payload: goodPayload,
      tenant: 't1',
      id: 'p1',
      revision: 3
    }
  ],
  [
    'gp_' + 'b'.repeat(32),
    {
      status: 'published',
      payload: hostile,
      tenant: 't1',
      id: 'p2',
      revision: 1
    }
  ],
  [
    'gp_' + 'e'.repeat(32),
    {
      status: 'published',
      payload: askPayload,
      tenant: 't1',
      id: 'p5',
      revision: 1
    }
  ],
  [
    'gp_' + 'c'.repeat(32),
    {
      status: 'paused',
      payload: goodPayload,
      tenant: 't1',
      id: 'p3',
      revision: 1
    }
  ],
  [
    'gp_' + 'd'.repeat(32),
    {
      status: 'published',
      payload: smsPayload,
      tenant: 't1',
      id: 'p4',
      revision: 1
    }
  ]
])
// Every library style, once as GROS makes it (the code is emailed) and once
// with the code on the screen: /style/<slug> and /style/<slug>/code.
const styles = new Map<string, string>()
for (const [i, style] of libraryStyles.entries()) {
  const compiled = compileTemplate({
    html: style.html,
    css: style.css,
    schema: style.schema
  }).compiled
  const own = generateContent(compiled, brand).content
  for (const showCode of [false, true]) {
    const id =
      'gp_' + (showCode ? 'c0de' : '0000') + i.toString(16).padStart(28, '0')
    popups.set(id, {
      status: 'published',
      payload: publishPayload(
        compiled,
        {
          ...own,
          values: { ...own.values, privacyUrl: content.values.privacyUrl },
          origins: content.origins,
          display: content.display,
          success: { showCode }
        },
        brand.brandName
      ),
      tenant: 't1',
      id: `style-${i}${showCode ? '-code' : ''}`,
      revision: 1
    })
    styles.set(`/style/${style.slug}${showCode ? '/code' : ''}`, id)
  }
}
const events = new Set<string>()
type Signup = {
  id: string
  popup: string
  submission: string
  email: string
  emailHash: string
  ipHash: string
  phone: string | null
  sms: boolean
  answers: { question: string; answer: string }[]
  state: string
  detail?: string
  at: number
}
const signups: Signup[] = []
let failNext = 0
const db = {
  async rpc(fn: string, a: Record<string, string>) {
    const row = popups.get(a.public_id)
    if (fn === 'popup_public_config') {
      if (!row || row.status !== 'published') return { data: null, error: null }
      return {
        data: {
          tenant: row.tenant,
          popup: row.id,
          revision: row.revision,
          payload: row.payload
        },
        error: null
      }
    }
    if (fn === 'record_popup_event') {
      if (
        !row ||
        row.status !== 'published' ||
        !row.payload.origins.includes(a.origin)
      )
        return { data: false, error: null }
      const k = a.public_id + '|' + a.kind + '|' + a.dedupe
      if (events.has(k)) return { data: false, error: null }
      events.add(k)
      return { data: true, error: null }
    }
    if (fn === 'record_popup_signup') {
      if (failNext > 0) {
        failNext--
        return { data: null, error: { code: 'XX000' } }
      }
      if (!row || row.status !== 'published')
        return { data: null, error: { code: 'PT409' } }
      if (!row.payload.origins.includes(a.origin))
        return { data: null, error: { code: '42501' } }
      const same = signups.find(
        (s) =>
          s.popup === a.public_id &&
          (s.submission === a.submission || s.emailHash === a.email_hash)
      )
      if (same)
        return {
          data: { id: same.id, new: false, state: same.state },
          error: null
        }
      const recent = signups.filter(
        (s) =>
          s.popup === a.public_id &&
          s.ipHash === a.ip_hash &&
          Date.now() - s.at < 600000
      )
      if (recent.length >= 5) return { data: null, error: { code: 'PT429' } }
      const s: Signup = {
        id: randomUUID(),
        popup: a.public_id,
        submission: a.submission,
        email: a.email,
        emailHash: a.email_hash,
        ipHash: a.ip_hash,
        phone: a.phone,
        sms: a.sms_consent,
        answers: Array.isArray(a.answers) ? a.answers : [],
        state: 'received',
        at: Date.now()
      }
      signups.push(s)
      events.add(a.public_id + '|submit|signup:' + s.id)
      return { data: { id: s.id, new: true, state: 'received' }, error: null }
    }
    if (fn === 'add_popup_signup_phone') {
      const s = signups.find(
        (x) =>
          x.popup === a.public_id &&
          x.submission === a.submission &&
          x.emailHash === a.email_hash
      )
      if (!s || s.phone)
        return { data: { added: false, sent: false }, error: null }
      s.phone = a.phone
      s.sms = true
      return { data: { added: true, sent: s.state === 'sent' }, error: null }
    }
    if (fn === 'finish_popup_signup') {
      const s = signups.find((x) => x.id === a.signup)
      if (s) {
        s.state = a.state
        s.detail = a.detail
      }
      return { data: null, error: null }
    }
    return { data: null, error: { code: '42883' } }
  }
}

function send(
  res: http.ServerResponse,
  status: number,
  body: unknown,
  headers: Record<string, string>
) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}
async function readBody(req: http.IncomingMessage) {
  let t = ''
  for await (const c of req) t += c
  if (t.length > 4096) return null
  try {
    return JSON.parse(t)
  } catch {
    return null
  }
}

http
  .createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://127.0.0.1:4200')
    const origin = (req.headers.origin as string) ?? null
    if (url.pathname === '/api/popups/v1/embed') {
      res.writeHead(200, {
        'content-type': 'application/javascript; charset=utf-8',
        'access-control-allow-origin': '*',
        'cross-origin-resource-policy': 'cross-origin'
      })
      return res.end(popupLoader)
    }
    if (url.pathname === '/__state')
      return send(
        res,
        200,
        {
          signups: signups.map(
            ({ email, state, detail, phone, sms, popup, answers }) => ({
              email,
              state,
              detail,
              phone,
              sms,
              popup,
              answers
            })
          ),
          events: [...events]
        },
        {}
      )
    if (url.pathname === '/__reset') {
      signups.length = 0
      events.clear()
      failNext = 0
      return send(res, 200, { ok: true }, {})
    }
    if (url.pathname === '/__fail') {
      failNext = Number(url.searchParams.get('n') ?? 1)
      return send(res, 200, { failNext }, {})
    }
    const m = url.pathname.match(
      /^\/api\/popups\/v1\/([^/]+)\/(config|events|signup)$/
    )
    if (!m) return send(res, 404, { error: 'Not found' }, {})
    if (req.method === 'OPTIONS') {
      res.writeHead(204, corsHeaders(origin))
      return res.end()
    }
    const id = m[1]!
    const what = m[2]!
    const answer =
      what === 'config'
        ? await popupConfig(db, id, origin, {
            // As the real route: `?group=` is what one visitor sees.
            group: groupParam(
              new URL(req.url ?? '/', 'http://localhost').searchParams.get(
                'group'
              )
            ),
            arm: 'a'
          })
        : what === 'events'
          ? await popupEvent(db, id, origin, await readBody(req))
          : await popupSignup(
              db,
              id,
              origin,
              req.socket.remoteAddress ?? 'unknown',
              await readBody(req),
              fakeSubscriber
            )
    send(res, answer.status, answer.body, corsHeaders(answer.origin))
  })
  .listen(4200, '127.0.0.1')

const products = [
  'Field overshirt',
  'Canvas trouser',
  'Wool beanie',
  'Linen shirt',
  'Work jacket',
  'Garden apron'
]
const page = (title: string, id: string) =>
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>' +
  title +
  '</title>' +
  '<style>body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#14201a;background:#f6f2ea}header{display:flex;justify-content:space-between;align-items:center;padding:18px 32px;background:#fff;border-bottom:1px solid #e5dfd3}main{max-width:1040px;margin:40px auto;padding:0 24px;display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:24px}.p{background:#fff;border-radius:12px;padding:16px}.ph{height:200px;border-radius:8px;background:linear-gradient(135deg,#d9e4da,#b9cdbb)}h1{font-size:20px;margin:0}</style></head>' +
  '<body><header><h1>Field &amp; Co (test storefront)</h1><nav>Shirts · Trousers · Journal</nav></header><main>' +
  products
    .map(
      (n, i) =>
        '<div class="p"><div class="ph"></div><p><strong>' +
        n +
        '</strong><br>USD ' +
        (48 + i * 7) +
        '.00</p></div>'
    )
    .join('') +
  '</main><script async src="http://127.0.0.1:4200/api/popups/v1/embed" data-gros-popup="' +
  id +
  '"></script></body></html>'

http
  .createServer((req, res) => {
    const path = new URL(req.url!, 'http://localhost:4100').pathname
    if (path === '/styles') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(libraryStyles.map((s) => s.slug)))
    }
    const style = styles.get(path)
    const id = style
      ? style
      : path.startsWith('/hostile')
        ? 'gp_' + 'b'.repeat(32)
        : path.startsWith('/paused')
          ? 'gp_' + 'c'.repeat(32)
          : path.startsWith('/sms')
            ? 'gp_' + 'd'.repeat(32)
            : path.startsWith('/ask')
              ? 'gp_' + 'e'.repeat(32)
              : 'gp_' + 'a'.repeat(32)
    const headers: Record<string, string> = {
      'content-type': 'text/html; charset=utf-8'
    }
    if (path.startsWith('/strict'))
      headers['content-security-policy'] =
        "script-src 'self' http://127.0.0.1:4200; connect-src http://127.0.0.1:4200"
    res.writeHead(200, headers)
    res.end(page(path === '/' ? 'Home' : path, id))
  })
  .listen(4100, '0.0.0.0')
console.log('ready')
