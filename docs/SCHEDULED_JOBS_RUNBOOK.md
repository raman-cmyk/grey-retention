# Scheduled jobs runbook (STAB-001)

Background work — sample copy drafts, design renders, sample scheduling and cancelling, result pulls, daily reports and health checks, standing (L1) scheduling policy — waits in the job queue until a worker runs it. Before STAB-001 that only happened when someone pressed a "Run … jobs" button. Now a scheduled worker runs it on its own.

## How it works

| Piece                                  | What it does                                                                                                                                                                                                                                      |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `GET /api/internal/jobs`               | The worker. Needs `Authorization: Bearer <CRON_SECRET>`; anything else gets `401` and runs nothing.                                                                                                                                               |
| `.github/workflows/scheduled-jobs.yml` | Calls the worker every 30 minutes (minute 3 and 33) once switched on. This is the frequent trigger.                                                                                                                                               |
| `vercel.json` cron                     | Calls the worker once a day, some time between 01:00 and 02:00 UTC (Hobby crons are not minute-exact). A backstop.                                                                                                                                |
| `features/cron/scheduler.ts`           | Visits workspaces in bounded batches: waiting work first, then daily housekeeping for the rest.                                                                                                                                                   |
| `POST /api/internal/jobs` (unchanged)  | Loopback-only test dispatch for one workspace; refused anywhere but a local fake stack.                                                                                                                                                           |
| `GET /api/internal/photo-checks`       | POP-FIX-105: one-time brand photo checks, up to 100 s; the workflow calls it right after the worker. Same secret.                                                                                                                                 |
| `GET /api/internal/popup-optimizer`    | POP-AUTO-103: self-optimizing popups, up to 40 s: decides running tests and starts the next ones; the workflow calls it after the photo checks. Same secret.                                                                                      |
| `GET /api/internal/autopilot`          | AUTOPILOT-001: stores on Autopilot, up to 280 s: reads past campaigns, plans and makes the next ones. It never schedules; the campaign delivery call does. Uses paid AI only when `STRATEGY_AGENTS` and `EMAIL_BUILD_AGENTS` are on. Same secret. |
| `GET /api/internal/shopify/check`      | SHOPIFY-ACCESS: stock, prices and discount codes of connected Shopify stores, read only, up to 60 s. Called hourly (minute 47) by `.github/workflows/shopify-check.yml`. Does nothing unless `SHOPIFY_MODE=live`. Same secret.                    |

One request visits at most 100 workspaces, claims at most 4 jobs per workspace per visit (up to 3 visits when a workspace still has more), and starts no new visit after 40 seconds (the route may run for 60). Workspaces it did not reach are reported as `deferred` and picked up by the next run.

The response contains counts only, for example `{"live":false,"tenants":3,"processed":5,"failed":0,"deferred":0,"rounds":1}`.

### Safety

- **Fails closed.** No secret configured, a secret shorter than 32 characters, a wrong secret or a non-`Bearer` header → `401`. `ADAPTER_MODE=real` (or any value other than `fake`) → `503`: this worker only has sample (fixture) providers. Nothing talks to live Klaviyo, Shopify or email.
- **No paid AI.** AI rewrites (`email.rewrite`) and uploaded-file imports (`email.import`) are never picked up. They keep their own resume path on the owner's page, so the scheduler cannot start or retry anything that costs real money.
- **Safe to run twice at once.** Vercel and GitHub may overlap, and cron delivery is at-least-once. Each job is claimed under the workspace lock with one lease (`claim_job`, `for update skip locked`), retries stop after 4 attempts, stale leases are recovered, and daily housekeeping jobs have unique keys. The browser test `tests/e2e/scheduled-sweep.spec.ts` runs three sweeps at the same moment and checks every job ran exactly once. It also checks that a job whose retry wait has passed runs again (attempt 2), a job left by a crashed worker is picked up again (attempt 2), and a job that already used its fourth attempt is marked failed instead of tried a fifth time.
- **Paused workspaces are skipped.** Only `active` workspaces are visited (waiting work is looked up with that filter in the same query); the database re-checks this on every claim.
- **Klaviyo is write-locked.** No scheduled run, job or agent can change anything in a Klaviyo account while the write lock is on (the default; only `KLAVIYO_WRITE_LOCK=unlocked`, set on a separate, explicit owner instruction, releases it for them; `only:…` opens the flows of one key and nothing a scheduled run does). Reads and the read-only reports still work. See [KLAVIYO_WRITE_LOCK.md](KLAVIYO_WRITE_LOCK.md).
- **One broken workspace does not stop the others.** Its visit is counted in `failed`, logged with the workspace ID and error code (never a message or secret), and its jobs stay queued for the next run.

## Setup (Raman)

You need one random secret and you put the **same value** in two places. Do not paste it in chat, an issue or a commit.

1. **Make the secret.** Use your password manager to generate a random password of at least 40 characters, letters and numbers only (no spaces or quotes).
2. **Vercel:** Project `grey-retention-app` → Settings → Environment Variables → add `CRON_SECRET` with that value for **Production** → Save → redeploy (Deployments → latest → Redeploy) so the app sees it.
3. **GitHub secret:** repository → Settings → Secrets and variables → Actions → **Secrets** tab → New repository secret → name `CRON_SECRET`, same value.
4. **Turn on GitHub Actions** if it is still off: repository → Settings → Actions → General → "Allow all actions and reusable workflows" → Save. Without this neither CI nor the 30-minute schedule runs (the daily Vercel cron still does).
5. **Switch the 30-minute schedule on** (read the cost note first): same page as step 3 → **Variables** tab → New repository variable → name `SCHEDULED_JOBS_ENABLED`, value `true`. Until this exists every scheduled run is skipped and uses no Actions minutes.

### Check it works

- GitHub → Actions → **Scheduled jobs** → "Run workflow". The run log ends with a line like `{"live":false,"tenants":…}`. A red run shows the reason in the app's own words: the secret is missing, `401 (Unauthorized)` (the two secrets differ) or `503` (server setup).
- **Retries (CI-005):** each of the seven scheduled workflows (Scheduled jobs, Onboarding readers, Inbox tagging, Inbox screenshots, Klaviyo results, Shopify check, Studio renders) tries its first call (Inbox screenshots and Studio renders: the check for waiting work) once more after 2 minutes when it gets no answer or an error. A yellow "Trying again in 2 minutes" line is not a failure; the run is red only when both tries fail. Spaces and line breaks at either end of `CRON_SECRET` (an easy slip when pasting) are ignored in GitHub and in the app.
- **Failure emails are off** (owner, 15 Nov): check the Actions tab after a batch of merges. A yellow warning means some workspace visits stopped on an error; their jobs wait for the next run and the Vercel function logs show the error code.
- Or queue some sample work (for example "Generate copy" on a campaign) and wait up to 30 minutes: the campaign moves on without pressing "Run fixture jobs".

### Pause or change

- **Pause:** GitHub → Settings → Secrets and variables → Actions → **Variables** tab → change `SCHEDULED_JOBS_ENABLED` to `false` (or delete it). Skipped runs use no Actions minutes. Set it back to `true` to resume. Queued work then waits for the daily Vercel run.
- **Different frequency:** edit the `cron:` line in `.github/workflows/scheduled-jobs.yml`.
- **Change the secret:** generate a new one, then update Vercel (and redeploy) and the GitHub secret one right after the other. Runs in between get `401` and do nothing; queued work simply waits for the next run.
- The address is fixed to `https://grey-retention-app.vercel.app` and HTTPS only, so the secret is never sent anywhere else.

### Cost note

The repository is private, so GitHub Actions minutes count against the account allowance (GitHub Free: 2,000 minutes a month; Pro: 3,000). GitHub rounds every run up to one minute. Every 30 minutes (Raman's choice, November 6, 2026) is about **1,500 minutes a month**. That leaves about 500 free minutes for CI, which is roughly 20 runs of the browser check (see `docs/CI_RUNBOOK.md`). When minutes run out, Actions stops (including CI) until next month unless a spending limit is set. Options: set a spending limit (Settings → Billing), run hourly (`cron: '3 * * * *'`, about 750 minutes), or switch the schedule off and rely on the daily Vercel run. A later option is a database-side schedule (Supabase `pg_cron`), which costs no Actions minutes.

## The Inspiration inbox (INB-001, INB-002)

Each sweep first reads the Inspiration inbox, for at most 18 seconds. It reads Gmail when `INBOX_IMAP_USER` and `INBOX_IMAP_APP_PASSWORD` are set in Vercel, and the sample inbox otherwise. It records new newsletters and keeps every image they use. Then the workspace jobs run in what is left of the time.

A server function cannot run a browser, so the **600px screenshot** of each new email is taken by a second workflow, **Inbox screenshots** (`.github/workflows/inbox-screenshots.yml`). It runs at minutes 18 and 48, 15 minutes after each sweep, and needs nothing new: the same `CRON_SECRET` secret and the same `SCHEDULED_JOBS_ENABLED=true` variable switch it on and off.

- **When nothing is waiting**, a run makes one small request and stops, in a few seconds.
- **When emails are waiting**, it installs Chromium (about two minutes) and photographs up to 20 emails per run. It opens each one with JavaScript off and only that email's own stored files allowed.
- **Its log shows counts only**, for example `Screenshots taken: 3. Failed: 0.`
- **Check it:** GitHub → Actions → **Inbox screenshots** → "Run workflow".
- **Stop reading the real inbox without a code change:** set `INBOX_TRANSPORT=fake` in Vercel, then redeploy (Deployments → latest → Redeploy) so the app sees it.

## The design studio's pictures (DST-001)

A designed email has sections drawn as pictures (the design studio, D25). A server function cannot run a browser, so a workflow draws them: **Studio renders** (`.github/workflows/studio-renders.yml`). It runs every 10 minutes (minutes 5, 15, … 55) and needs nothing new: the same `CRON_SECRET` secret and the same `SCHEDULED_JOBS_ENABLED=true` variable switch it on and off.

- **When nothing is waiting**, a run makes three small requests and stops, in a few seconds: one peek for sections, one for the emails' views (DST-005b), and the designs waiting for their pictures carry on. Nothing asks for pictures until "Create email" uses the design studio (`DESIGN_STUDIO`), so for now every run is idle.
- **When pictures are waiting**, it installs Chromium (about two minutes) and draws up to 24 pictures per run: first the designed sections, then the emails' views (desktop 600 px, phone 375 px, dark mode). Each is drawn with JavaScript off and only its own pictures and fonts allowed, and uploaded straight into the private `studio-renders` bucket.
- **Its log shows counts only**, one line for each kind, for example `Sections drawn: 3. Failed: 0. Not recorded: 0.` and `Email views drawn: 3. Failed: 0. Not recorded: 0.` ("Not recorded": the app did not take the result; the picture is drawn again once its lease runs out). A run stops after 6 minutes, or when the browser stops. The repository is public, so its logs are too: it never prints a section, a link or the secret.
- **Cost:** the repository is public, so GitHub Actions minutes are free for it (the cost note above was written when it was private).
- **Check it:** GitHub → Actions → **Studio renders** → "Run workflow".
- **Pause it** with the same `SCHEDULED_JOBS_ENABLED` switch as the other jobs.

## The pipeline watch (OPS-WATCH-001)

The **Pipeline watch** workflow asks the app what looks broken (`/api/internal/watch`) every hour and after every Scheduled jobs run, and keeps one GitHub issue, **GROS pipeline alarm**, in step with the answer. GitHub emails Raman when the issue opens and when a new kind of problem appears; the issue closes itself when everything is healthy. It needs nothing new: the same `CRON_SECRET` secret and `SCHEDULED_JOBS_ENABLED=true` variable.

It reports, in plain words: the sweep not running for 6 hours; the inbox stuck re-reading old emails or failing three times in a row; an AI agent failing every call for a day (with the likely cause, e.g. a shut-down model answering HTTP 404); competitor emails unlabelled for more than a day; jobs that gave up; the daily AI budget stopping work; and AI models that are shut down, shutting down soon, or not rechecked in 90 days. It reads counts and codes only, never email content or names, because the issue is public.

A code-default AI model whose shutdown day in `lib/providers/model-retirements.ts` has come is replaced automatically by the replacement recorded there. A model set explicitly in the environment is kept, and the watch raises an alarm for it instead.

## What GROS needs (ONB-201)

The **Needs check** workflow (`.github/workflows/needs-check.yml`) calls `/api/internal/needs` every hour at minute 38. The app hands out each active workspace once a day and saves the state of every need: Klaviyo, website, logo, photos, the GROS line on the store and the rest (`features/needs/registry.ts`). It needs nothing new: the same `CRON_SECRET` secret and `SCHEDULED_JOBS_ENABLED=true` variable.

- **When something that was ready stops**, the team gets one notice. If the owner must act, it comes at once. If GROS uses a stand-in, it comes only when a check at least 12 hours later still finds it.
- **A need that could not be read is never called missing.** It keeps its last state and counts in `unread`.
- **Photos** that ran out of tries for a reason fixed since then are queued again first (`revived`; `null` means this step failed).
- **Its log shows counts only**, for example `{"revived":0,"checked":3,"failed":0,"told":1,"unread":0}`. A workspace in `failed` is tried again by a run at least an hour later; the Vercel function logs show its code.

## Email angles

**Email angles** (`.github/workflows/email-angles.yml`) runs every hour at minute 34. It gives each sent email its angle (the reason to buy), offer and holiday, once. It only reads Klaviyo and needs nothing new: the same `CRON_SECRET` secret and the same `SCHEDULED_JOBS_ENABLED=true` variable switch it on and off.

## Not covered yet

- The "Run fixture jobs" buttons still exist; hiding them from brand owners is STAB-002.
- AI rewrites and file imports resume from the owner's page, not from the scheduler (by design, see Safety).
- There is no admin screen for the last run's status, duration and errors yet (register item OPS-014); use the GitHub Actions run log or Vercel function logs.
- With more than 1,000 active workspaces, daily housekeeping would need cursor paging; workspaces with waiting jobs are still found and visited first.
- A workspace visit that starts just before the 40-second cut-off can run past Vercel's 60-second limit. If it is stopped mid-job, that job's lease is recovered on the next run and one of its four attempts is used.
