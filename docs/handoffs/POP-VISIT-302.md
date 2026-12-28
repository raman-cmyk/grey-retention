# POP-VISIT-302 — Who sees the popup, and a clear check before going live

- Status: review
- Branch/worktree: `claude/project-thread-se0fo6`
- Owner request: the check window was confusing, and he could not choose whether the popup shows to new or existing visitors.
- What he sees: "Who sees it" with ticks for New visitors, Came back and Bought before, and "Also when they are about to leave", in the check before going live and in the editor's display settings. Other popups are one card; each problem is said once; "Turn all off" for several.
- Changed contracts: see Global decisions POP-VISIT-302.
- Migrations: none.
- Tests: `audience.test.ts`, `loader.test.ts`, `ready-screen.test.tsx`; browser journey in `tests/e2e/popups.spec.ts`; eight visitor cases in a real browser on the practice storefront.
- Known issues: not tried on a real store or a real Klaviyo account. "Bought before" needs the shopper signed in to the store.
- Next consumer: results per visitor.
