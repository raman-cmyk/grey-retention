# SITE-002 — every designed page live

Owner request (15 December 2026): "make sure all the pages are working rn".

## What changed

- **Sign in, sign up, forgot password, set new password** (`app/(gros-auth)/…`): the same working forms, server actions, labels and button words, now in the website look (`components/site/site-auth.tsx`): website top bar and footer, a white card with a character over its top edge, and a lime panel on sign up. After sign-up or a reset request, the form is replaced by a "Check your email" notice (`components/site/sent-notice.tsx`) that takes focus and keeps the server's message in `role="status"`. The top bar marks Log in / Get early access with `aria-current` on their own pages.
- **Not found** (`app/not-found.tsx`): website look with 404 tiles and the plain top bar (mark only, no sign-up, no footer, since signed-in owners and admins land here too); keeps the `Page not found` heading and `Back to Home` (`/home`), adds `Go to the website` (`/`).
- **Error page** (`app/error.tsx`) and the sign-in loading screen: same words inside the plain website look. `global-error.tsx` is unchanged.
- **Privacy** (`app/(auth)/layout.tsx`, `features/legal/policy-page.tsx`): same published text, website look, GROS type.
- **Static pages** in `public/`: `/maintenance`, `/preferences` (email settings; its form says it is not connected yet), `/email-previews` (the welcome, confirm and reset emails as pictures that open `/email-previews/*.html`, because the app forbids framing; not `/emails/…`, which an older redirect sends to `/plan`). The emails' confirm, reset and email-settings links are `{{ … }}` placeholders, so a copied template never points at an unconnected page.
- **Characters** in `public/art/*.svg`, taken from the approved website designs; still images, no motion.
- **Terms**: the website and the new top bar/footer no longer link `/terms`, which is a draft that answers Not found unless `LEGAL_DRAFTS=on` (POLICY-DRAFT).

## Unchanged on purpose

- Admin and designer sign-in, onboarding and the in-app Not found keep the focused GROS shell.
- No auth logic, redirects, proxy rules or security headers changed.

## Known limits

- `/terms` with the switch off renders an empty 404 in development; it did the same before this change.
- The emails are previews only. The emails Supabase actually sends are set in the Supabase dashboard.
- `/preferences` and the contact/demo forms are not connected to a backend.

## Verification

- `format:check`, `lint`, `typecheck`, unit tests; `features/marketing-site/site.test.ts` now covers the new static pages, the email files, the top bar's links, the Terms rule, and that no redirect catches a website file.
- Local dev: every page opened at 1440 px and 360/390 px with no horizontal scroll.
