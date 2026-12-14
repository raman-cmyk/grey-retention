# SITE-001 — Marketing website on the home page

Owner request, 15 December 2026: put the new GROS marketing website live. The owner chose the app's own home page: the website shows at `/`, and its Log in and Get early access buttons open the app's real `/login` and `/signup`.

## What changed

- **Static files in `public/`**: `index.html` (home), `pricing.html`, `about.html`, `contact.html`, `demo.html`, `changelog.html`, the shared `site.css`, `loader.js` (loading screen shown only on slow loads), `og.png` (share image) and the Urbanist font (`public/fonts/`, SIL Open Font License, self-hosted so the app's content security policy needs no change). Designed with the owner in Claude; plain HTML, CSS and browser script, no build step.
- **`next.config.ts` rewrites (`beforeFiles`)**: `/` shows `index.html` (checked before `app/page.tsx`, which only redirected to `/login`), and `/pricing`, `/about`, `/contact`, `/demo`, `/changelog` show their files. `marketingPages` is exported for the test. No app route is shadowed; the auth proxy matcher does not cover these paths, so they stay public.
- **Links into the app**: Log in → `/login`, Get early access → `/signup`, Privacy → `/privacy`, Terms → `/terms` (the published policies, unchanged). The website's own draft log-in, sign-up, password, legal, error and email preview pages were not deployed.
- **Root config (narrow)**: `.prettierignore` and `eslint.config.mjs` ignore `public/` so the static files are published as written.
- **Test**: `features/marketing-site/site.test.ts` — every rewrite points at an existing file, no app route is shadowed, every link goes to a site page, a site file or a real app route, and no page loads anything from another host.

## Known limits (honest preview behaviour)

- The Contact and Book a demo forms validate, then say "isn't connected on this preview yet". Nothing is sent or saved. Each has `data-endpoint=""` and a `// CONNECT HERE` line.
- The Klaviyo, Shopify and Gmail logo tiles show the brand name in text until official logo files are added at `public/logos/klaviyo.svg`, `shopify.svg`, `gmail.svg`. WooCommerce stays text (its trademark rules forbid logo use without a licence).
- `og:image` is the relative `/og.png`; some link previews need the full address once the domain is final.
- Pricing shows plans without prices (prices not final).

## Verification

- `pnpm verify` (format check, lint, typecheck, unit tests, build).
- The pages were checked earlier in a browser at 1440 px and 390 px (no errors, no sideways scroll, gravity hero, menu, FAQ and form notices working).
- No database, provider, email or AI change.
