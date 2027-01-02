# ADM-MENU-001: a clearer admin area

**Status:** ready for review. Owner request of 2 Jan 2027: "Work on admin page, make it better". He did not name a page, so every admin page was opened and the worst problems were fixed.

## Owned paths

`components/gros/admin-nav*.tsx`, `app/(admin)/admin/{layout,page}.tsx`, `app/(admin)/admin/support/`, `features/admin-console/{nav-data,store-setup,ui,users-screen,prompts-screen}*`, `features/operations/{panels,support-panel,actions}*`, `features/new-clients/admin-screen.tsx`.

## What changed

- **Menu.** All 20 pages fit a 790 px high window (before, the System group was below the edge). Support and New clients show how many wait. A search box finds a page or a store; Enter opens the first one. The counts and stores are read beside the page (a promise from the layout), so no page waits for them. A failed read shows no count. "Templates" is now called "Email blocks", which is what it holds. `/admin` opens the Dashboard.
- **Support** (`/admin/support`) is its own page. It was the last card of Operations. Each question names its store, shows who wrote each message and when, and a reply takes it off the waiting count. Closed ones are behind Closed.
- **Operations.** The switches show as one table: needs a fix, off, on. Jobs show the failed and working ones; finished ones are a number. Removed: the "fixture package" forms (Plans and billing does this), the workspace list (Stores has it) and Provider health, which said Klaviyo connections are not built.
- **Store side of Support** (`features/settings/support-card.tsx`): a store's reply always opens its question again, so a second question is never missed.
- **New clients** lists the stores that are still setting up and what each waits for. A **store's** Overview shows the five setup steps while any is open, and a support visit can start there.
- **Users** can be filtered: never signed in, no store, switched off. **Prompt library** has one search line and one-click workflows. The three cost totals are only on AI cost now.

## Contract changes

`operationAction` no longer takes `define_package` or `assign_package`. The database commands stay: the budget scripts and pgTAP tests use them. `LiveSwitch` has an optional `unseen`. No migration, no dependency, no AI prompt.

## Limits

- User filters look at the accounts on the page: the 200 newest, or what the search found.
- The counts are read when the admin area opens and after an action, not every minute.
- Checked with sample stores on a local database, not with live data.
