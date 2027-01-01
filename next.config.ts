import type { NextConfig } from 'next'
import { realpathSync } from 'node:fs'
import { join, relative } from 'node:path'
import {
  clientDesignConsentHeaders,
  clientDesignConsentPath
} from './features/client-design/consent-policy'

const isDevelopment = process.env.NODE_ENV === 'development'

// Resolve pnpm's aliases before tracing so one asset is never emitted at both
// a symlinked package path and its canonical store path.
const captureRuntimeFiles = [
  ['playwright-core', 'browsers.json'],
  ['@sparticuz/chromium', 'bin', '*.br']
].map(([name, ...parts]) =>
  relative(
    process.cwd(),
    join(realpathSync(join('node_modules', name!)), ...parts)
  ).replaceAll('\\', '/')
)

const contentSecurityPolicy = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  `img-src 'self' blob: data: https:${isDevelopment ? ' http://127.0.0.1:54321' : ''}`,
  // Brand popup previews load the store's own font files (srcdoc frames
  // inherit this policy), so https fonts are allowed; fonts cannot run code.
  "font-src 'self' data: https:",
  "connect-src 'self' https://*.supabase.co wss://*.supabase.co",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
  ...(!isDevelopment ? ['upgrade-insecure-requests'] : [])
].join('; ')

const securityHeaders = [
  { key: 'Content-Security-Policy', value: contentSecurityPolicy },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(), geolocation=()'
  },
  ...(isDevelopment
    ? []
    : [
        {
          key: 'Strict-Transport-Security',
          value: 'max-age=63072000; includeSubDomains; preload'
        }
      ])
]

/**
 * UI-OLDc: old client pages and the GROS screen that replaces each. A
 * page whose job a GROS screen does opens it; a page the v2 brief dropped
 * opens the closest one (the bill optimizer, the old reports).
 */
const oldClientPages: [source: string, destination: string][] = [
  // "Use this design" and the draft it saves.
  ['/first-draft', '/inspiration/use'],
  ['/campaigns/:campaignId', '/plan/draft/:campaignId'],
  // The Klaviyo key is on Settings.
  ['/connections', '/settings?section=connections'],
  // The standalone Results page is retired.
  ['/results', '/plan'],
  ['/reports', '/plan'],
  // Following brands and their emails are on Inspiration.
  ['/competitors', '/inspiration'],
  ['/competitor-agent', '/inspiration'],
  ['/competitor-agent/:subscriptionId', '/inspiration'],
  ['/email-library', '/inspiration'],
  ['/email-library/:emailId', '/inspiration/use?reference=:emailId'],
  // The old campaign calendar: the next 15 days are the Plan.
  ['/campaign-agent', '/plan'],
  // Onboarding is Setup (UI-ONBb..e).
  ['/get-started', '/setup'],
  // Not part of v2: the closest GROS screen.
  ['/optimizer', '/settings'],
  // UI-BRAND: Brand and Brand assets are GROS pages; since UI-BRAND-2 Brand
  // is a main page at /brand (owner decision of 25 Nov), with the Brand
  // book and Brand assets under it. The old Copy & Voice address opens the
  // Tone of voice card; the old Store tab (Shopify, hidden in v2) opens
  // Brand as it did; their short stay under Settings opens them too.
  ['/store', '/brand'],
  ['/assets', '/brand/assets'],
  ['/settings/brand', '/brand'],
  ['/settings/brand/book', '/brand/book'],
  ['/settings/assets', '/brand/assets'],
  // DES-ENGINE-003b: the old "Add an email you like" pages (paste or upload,
  // then copy or rewrite, and their results) are retired: your own emails
  // are added on Inspiration (Add your own email) and made on the Plan.
  ['/import-reference', '/inspiration/add'],
  ['/import-reference/files/:fileImportId', '/inspiration/add'],
  ['/create-email/:importId', '/inspiration/add'],
  ['/emails/:resultId', '/plan']
]

/** UI-KLV: the old Klaviyo detail pages and their GROS pages under Results. */
const klaviyoPages: [source: string, destination: string][] = [
  ['/campaigns/klaviyo/:campaignId', '/results/campaigns/:campaignId'],
  ['/flows/:flowId', '/results/flows/:flowId'],
  ['/flow-messages/:messageId', '/results/flow-emails/:messageId'],
  ['/metrics/:metricId', '/results/metrics/:metricId']
]

/** SITE-001: marketing website addresses and the static file each serves. */
export const marketingPages: [source: string, destination: string][] = [
  ['/', '/index.html'],
  ['/pricing', '/pricing.html'],
  ['/about', '/about.html'],
  ['/contact', '/contact.html'],
  ['/demo', '/demo.html'],
  ['/changelog', '/changelog.html'],
  // SITE-002: the planned-maintenance page, email settings and the
  // previews of the account emails.
  ['/maintenance', '/maintenance.html'],
  ['/preferences', '/preferences.html'],
  ['/email-previews', '/email-previews.html']
]

const nextConfig: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  typedRoutes: true,
  // The IMAP client (INB-001) loads its parts at run time; keep it unbundled.
  serverExternalPackages: [
    'imapflow',
    '@sparticuz/chromium',
    'playwright-core'
  ],
  // Turbopack cannot infer these packages' runtime-resolved data files.
  // Keep both the browser registry and compressed Lambda binaries in the
  // functions that capture references or render generated emails.
  outputFileTracingIncludes: Object.fromEntries(
    [
      '/api/v1/reference-campaigns',
      '/api/internal/reference-campaigns',
      '/api/v1/admin/library-crawl',
      '/api/internal/library-crawl',
      '/api/v1/gros/**',
      '/gros'
    ].map((route) => [route, captureRuntimeFiles])
  ),
  experimental: { serverActions: { bodySizeLimit: '12mb' } },
  // SITE-001: the public marketing website is static files in public/.
  // The home page shows it (checked before app/page.tsx, which only sent
  // visitors to /login); its pages answer at short addresses. The app's
  // own pages (/login, /signup, /privacy, /terms …) are unchanged.
  async rewrites() {
    return {
      beforeFiles: marketingPages.map(([source, destination]) => ({
        source,
        destination
      }))
    }
  },
  // UI-HOMEb: the old dashboard is retired; its address (and old
  // bookmarks and emails pointing at it) opens Home.
  async redirects() {
    return [
      // ONB-CLIENT-001: when Supabase does not take the address GROS asked
      // for, the link in its email comes back to the home page, where nothing
      // used its code: the person was confirmed but never signed in.
      ...['code', 'error_code'].map((key) => ({
        source: '/',
        has: [{ type: 'query' as const, key }],
        destination: '/auth/callback',
        permanent: false
      })),
      { source: '/dashboard', destination: '/home', permanent: false },
      // UI-INSa: the old inspirations library is Inspiration now.
      {
        source: '/library/inspirations',
        destination: '/inspiration',
        permanent: false
      },
      // UI-SETc: the old Team page is retired; the team and who changed
      // what are on Settings.
      {
        source: '/team',
        destination: '/settings?section=team',
        permanent: false
      },
      // UI-SETd: holidays and events are a page under Settings.
      {
        source: '/holidays',
        destination: '/settings/holidays',
        permanent: false
      },
      // UI-SETd: support and feature requests are cards on Settings.
      {
        source: '/support',
        destination: '/settings?section=help#support',
        permanent: false
      },
      {
        source: '/feedback',
        destination: '/settings?section=help#requests',
        permanent: false
      },
      // UI-AUTH: the old Profile page is Account, a GROS page under Settings.
      {
        source: '/profile',
        destination: '/settings/account',
        // Not cached by browsers while the GROS routes settle.
        permanent: false
      },
      // UI-AUDc: a segment's and a list's page are under Audiences, on the
      // GROS screens; old links (and bookmarks) open the new page.
      {
        source: '/segments/:segmentId',
        destination: '/audiences/segments/:segmentId',
        // Not permanent while the routes settle (a browser keeps a 308).
        permanent: false
      },
      {
        source: '/lists/:listId',
        destination: '/audiences/lists/:listId',
        permanent: false
      },
      // UI-KLV: a Klaviyo campaign's, a flow's, a flow email's and a
      // metric's page are GROS pages under Results; old links (and
      // bookmarks) open the new page, query strings passed on.
      ...klaviyoPages.map(([source, destination]) => ({
        source,
        destination,
        permanent: false
      })),
      // UI-OLDc: the last old client pages, each opening the GROS screen
      // that does its job now (old links, bookmarks and the old shell's
      // menu land there; query strings are passed on).
      ...oldClientPages.map(([source, destination]) => ({
        source,
        destination,
        // Temporary, like /support and /feedback: a browser never keeps
        // them, so a page that comes back later is not hidden.
        permanent: false
      }))
    ]
  },
  async headers() {
    return [
      { source: '/(.*)', headers: securityHeaders },
      {
        source: clientDesignConsentPath,
        headers: Object.entries(clientDesignConsentHeaders).map(
          ([key, value]) => ({
            key,
            value
          })
        )
      },
      // Email downloads are untrusted markup: later rules win, so the
      // attachment keeps an opaque sandbox instead of the app policy.
      ...[
        '/api/v1/emails/:resultId/export',
        '/api/v1/email-imports/:importId/file'
      ].map((source) => ({
        source,
        headers: [
          {
            key: 'Content-Security-Policy',
            value: "sandbox; default-src 'none'"
          }
        ]
      }))
    ]
  }
}

export default nextConfig
