# GROS-SMART-007: Ask GROS knows his popups

Status: built and tested on fakes and the local database; not tried with the live AI or a real Klaviyo account.
Lane: AI. Branch: with GROS-SMART-002 to 006.

## Why

"How is my popup doing?" and "why does nobody sign up?" are everyday questions. The popup's own chat could answer since GROS-SMART-006, but the main chat could only see forms made in Klaviyo and said nothing about the popups of this app.

## What changed

- New read `popup_results` (`features/gros/popup-results.ts`): on or off, headline, offer, where it shows, visitors, sign-ups and rate with their period, the last 24 hours against the 7 days before, open warnings, the running test and the tests that won.
- **No migration.** The popup tables stay closed to the worker. It uses the service-only commands that the needs list and the monitor already use (`need_popup_facts`, `popup_worker_read`, `popup_monitor_signals`); each takes the workspace. `popup_tests` and `popup_alerts` are read with the workspace in the filter.
- `features/popups/fact-words.ts`: the words shared by the popup page, the popup's chat and this read. `stateWords` moved there; `page-model.ts` still exports it.
- `asBrandPopup` in `features/popups/data.ts` turns the worker's row into the shape of the pages.
- Prompt `gros-assistant` 2026-12-30.3 and its guide: warnings before advice; "on but nobody sees it" is a different problem from weak words; no invented averages of other stores; a popup is changed on its own page.

## Rules it keeps

- A count that cannot be read is "unknown", never zero. Klaviyo's silence is not zero either.
- Fewer than 100 visitors: too early to judge.
- A live popup with unpublished changes: its new words are not told as what visitors see.
- "The website never loaded GROS" is only said when a live popup was not seen today and never before.
- No visitor and no email address. Every member may already see all of this on the Popups page.

## Limits

- Our own counts are only for the version that went live last, at most 30 days back. The popup's page shows all time, so the two can differ; the period is always in the result.
- What visitors answered stays on the popup's page: its command is for members only and would need a migration.
- The ten first popups get their numbers (live ones first); the rest are counted.

## Checks

- Format, lint, typecheck and build pass. All unit tests pass except `clone-agent-estimate.test.ts`, which only fails where fake AI is forced (see GROS-SMART-001).
- Local database, with the worker's own key: three stores, each saw only its own popups, visitors and warnings; a store without popups got the plain "no popup yet". The test rows were removed.
- `gros.spec.ts`: 4 of 4 on the local machine.
- Not checked: the live AI's wording, and a real Klaviyo form report.
