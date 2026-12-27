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
- WooCommerce stays plain text: Woo's trademark guidelines allow the name in text, not the logo.
- `og:image` is the relative `/og.png`; some link previews need the full address once the domain is final.
- Pricing shows plans without prices (prices not final).

## Verification

- `pnpm verify` (format check, lint, typecheck, unit tests, build).
- The pages were checked earlier in a browser at 1440 px and 390 px (no errors, no sideways scroll, gravity hero, menu, FAQ and form notices working).
- No database, provider, email or AI change.

## Follow-up, 26 December 2026: real logos (owner request)

- `public/logos/klaviyo.svg` (from klaviyo.com), `shopify.svg` and `gmail.svg` (gilbarbara/logos icon set) fill the "Works with your stack" tiles.
- `public/logos/brands/` holds eight real brand logos taken from each brand's own website and drawn in one colour. They replace the invented brands in the gravity hero, the "Your competitors, in one inbox" strip and the About page card. All eight are senders in the GROS competitor inbox. They are shown as brands GROS watches, never as customers.
- The sample emails still use the invented brand Northpeak, so no made-up email is attributed to a real company.
- To remove a brand, delete its row in the hero list in `public/index.html`, its two pills in the strip and, for the first three, its About page pill.

## Follow-up, 26 December 2026: new GROS logo (owner's pick)

- The owner chose the "Big" logo: fat lowercase letters with the crew's face as a lime "o". Files: `public/logos/gros.svg` (logo) and `gros-icon.svg` (the face on a forest tile).
- It replaces the forest disc and ring everywhere: website pages, browser tab icon, share image (`og.png`), sample emails and their pictures, and the app. In the app, `Logo` and `Mark` live in `components/gros/mark.tsx`; `app/icon.svg` and `app/apple-icon.png` are the app's icons.
- Use the logo on white, mist or forest, never on lime. Letters are outlines from Bagel Fat One (SIL Open Font License).
