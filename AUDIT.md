# Grey Retention audit against the PRD

Started 14 December 2026 by Claude Code for Raman (task: "audit the live app against the PRD and fix everything that's missing or broken").

**PRD used.** The newest build document is [`docs/MASTER_HANDOFF.md`](docs/MASTER_HANDOFF.md) (it calls itself "the one document to build GROS from"; section 8 is the list of basics). Product rules come from [`docs/VISION.md`](docs/VISION.md) and decisions D1–D27 in [`docs/BUILD_BRIEF.md`](docs/BUILD_BRIEF.md). The newest owner decisions are at the top of [`docs/PROJECT_TODOS.md`](docs/PROJECT_TODOS.md). Where the owner's newest words (this task, December 2026) differ from an older decision, the newest words win, and the difference is written under Decisions.

**Live app.** The live app is <https://grey-retention-app.vercel.app> (Vercel deploys `main`). `demo.gravtyretention.com` is the old, abandoned app, so it was not audited.

**How it was checked.** Code on `main` at `7f615f2`, read area by area, plus the signed-out pages of the live app in a browser. Signed-in screens were checked in code and tests, not by creating a real account on the live app (that would create a real workspace and send a real confirmation email).

**Other work running at the same time.** Several other build sessions are open on the same repo. Items they already cover are marked "(open PR #…)" and were left to them, so two sessions don't change the same files.

Legend: **Working** = code is there and tested. **Broken** = there, but wrong. **Missing** = not there. Status columns are updated as fixes land (see [`CHANGELOG.md`](CHANGELOG.md)).

## Working

### Auth and account

- Sign in (client and admin), sign up (server side), log out, forgot password, reset password, `auth/callback`, and returning to the same page after signing in again (`safeNext`).
- Protected routes: every client, admin and designer page checks the session on the server. Public on purpose: login, signup, forgot/reset password, privacy, auth callback.
- Change password while logged in (asks for the current password), with a browser test.
- Profile page (`/settings/account`) and Settings page.
- Record of who changed what: max discount, codes, Klaviyo connection, team and time zone go to `workspace_events` and show in Settings.

### Klaviyo

- Connect, disconnect (deletes the stored key), reconnect / change key, and the status card in Settings.
- Bad key on paste: clear message ending "Nothing was saved", at most 5 checks per 15 minutes.
- Key revoked later: background readers mark it revoked, pause reading and notify the owner. Audiences, Home and detail pages show a Reconnect button.
- Klaviyo slow or down: 10-second timeout, short retry when Klaviyo asks to slow down, background retries.

### Scope

- Klaviyo-only: no Shopify connect screen is reachable for an owner (but see Broken B2).
- The client sets the max discount (Settings > Campaign rules and the setup Discount step). It is enforced in copy checks, HTML checks, code checks before the Klaviyo push, the 15-day planner, Ask GROS drafts and reference-design campaigns.

### Campaigns and content

- Launch a sequence: the five steps (pick sequence → how aggressive → dates → reference designs → review and set up) work. The library has **34 sequence types in 6 groups, 207 touchpoints, 73 of them SMS**.
- Inspiration competitor inbox: mail to `<inbox>+<brand>@gmail.com` is matched to the brand by the `+tag`, checked against the brand's sender domains, with a fallback to the sender domain. An unknown tag is held and an admin task is opened to assign it.
- Exact mode ("Use this design"): copies a competitor email's section layout with the client's own copy, images and links.
- Plain-text letter emails: built, rendered with a real plain-text part, and pushed to Klaviyo as drafts.
- Popups: when the code is emailed, the success step says "Check your inbox" (hosted popup, Klaviyo form and editor).

### Every page

- Loading and error states exist on nearly every route (own or inherited). `app/not-found.tsx`, `app/(gros)/not-found.tsx`, `app/error.tsx` and `app/global-error.tsx` all exist.
- Page titles on every page.
- Server-side validation on the Settings offer forms, popup editor, add-your-own-email form, account, setup, invite and drafts.

## Broken

| #   | What                                                                                                                                                                                                                                                                                                                                                                | Status     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------- |
| B1  | `/campaign-design/[id]`: not covered by the session proxy, so after the session runs out the owner lands on login and is not sent back to the page. No loading or error page, and any server error shows as "Not found". (Checked live: the page redirects to `/login` with no return path.)                                                                        | Open       |
| B2  | Brand > Assets shows internal test tools to every real owner, including a "Sample catalog" card that is the old Shopify connection, and buttons that queue synthetic jobs. The server still accepts these test commands (including `shopify`) in live mode.                                                                                                         | Open       |
| B3  | Sign-up confirmation link has no return address, so it lands on `/`, which drops the code: the person is confirmed but not signed in and sees no message. A failed or expired link sends people to `/login?error=callback`, but the login page shows no message.                                                                                                    | Open       |
| B4  | Password rules differ: sign-up allows 8 characters, reset and change need 12.                                                                                                                                                                                                                                                                                       | Open       |
| B5  | `/plan/strategy`: "Try again" after an error goes to the Campaigns page instead of the strategy page. `/plan` error page still says "Plan" (the page is "Campaigns").                                                                                                                                                                                               | Fixed      |
| B6  | Admin detail pages that don't exist show the client "Back to Home" page instead of an admin page.                                                                                                                                                                                                                                                                   | Fixed      |
| B7  | Planner says "as many emails as you chose" and "blocked in your campaign rules", but the owner can't set sends per week or blackout days (sends per week comes from the Klaviyo history average; blackout days are always empty). Fixed together with M1.                                                                                                           | Open       |
| B8  | Setup brand step: when Klaviyo refuses the key it says "Reconnect Klaviyo" but only offers "Try again".                                                                                                                                                                                                                                                             | Open       |
| B9  | Launch a sequence: design picks are saved by position, so changing "how aggressive" silently drops or moves them. The wizard also says GROS saves every message as a draft, but SMS has no draft path, and the brief says "adapt" instead of using the exact-copy replicator. (open PR #815 fixes the picks; it edits the same files, so the wording is left to it) | In PR #815 |
| B10 | Changing the Klaviyo key to one from a different Klaviyo account is silent: the old account's data stays under the new one.                                                                                                                                                                                                                                         | Open       |

## Missing

| #   | What                                                                                                                                                         | Status                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------- |
| M1  | Campaigns autopilot: a "Run my emails" switch, autopilot rules (max discount, sends per week, blackout days) and a one-tap Pause. Nothing exists today.      | Open                    |
| M2  | Delete my account, and delete the whole workspace. The live Privacy Policy already promises both.                                                            | Open                    |
| M3  | "Send the confirmation email again" on screen (the server action exists, no screen uses it). Change email form (the server action exists, no form shows it). | Open                    |
| M4  | Links between login and sign-up, and a Privacy link from sign-up (spec §8). Live login has neither.                                                          | Open                    |
| M5  | Favicon, app icon and share image.                                                                                                                           | Open                    |
| M6  | Mobile layout: the client top bar only wraps (6 links + 2 icons stack into several rows on a phone). No compact menu.                                        | Open                    |
| M7  | Settings offer forms (max discount, margin, codes) show one message per card, not next to the field. "Plan a campaign" accepts past dates.                   | Open                    |
| M8  | Popups: skip photos that have text on them when GROS picks a popup image.                                                                                    | Fixed (PR #809)         |
| M9  | Rate limit per email/IP on login, sign-up and reset (today only Supabase's shared limit, counted against the server's address).                              | Open                    |
| M10 | Browser tests for sign-up, resend, forgot → reset, log out and an expired link.                                                                              | Open                    |
| M11 | SMS drafts: the sequence library plans 73 SMS touchpoints, but there is no SMS draft type or Klaviyo SMS push.                                               | Open (needs a decision) |

## Decisions made for Raman

Filled in as work lands. See the end of this file after the final update.
