# FLOW-122 — From a flow GROS built to its edit page, once it is in Klaviyo

Date: 2026-12-29

- Status: review
- Branch: `claude/flow-122-edit-saved-1798562019`
- Owned paths: `features/journey/change-panel.tsx` (the saved state only), one refusal in `features/journey/actions.ts`, one prop in `built-screen.tsx`
- Owner request: "Edit flows in Klaviyo". Another task, FLOW-EDIT-001 (raman-cmyk/grey-retention#1142), builds the edit page for any flow in Klaviyo. This task only joins the two.
- **Merge after raman-cmyk/grey-retention#1142.** The button opens `/journey/<Klaviyo flow>/edit`, which that pull request adds.
- Delivered: on a built flow that is saved in Klaviyo, Talk to GROS has the button "Edit this flow" (owner only) in place of "change it in Klaviyo". It says that the page keeps showing the flow as it was saved. No button while the flow is being saved, when the save stopped halfway, or when the flow is gone from Klaviyo or archived there.
- Tests: `features/journey/changes.test.tsx`.
- Checked on 29 Dec 2026 together with the code of #1142 at `08dcbbc`, sample data: Edit this flow opens the edit page, in the browser; the edit page changes one line of a cart email with GROS's Klaviyo tags and leaves the rest as it was. Not tried on a real Klaviyo account.
- Migrations, prompts, switches, contract changes: none.
- Known limits: the edit page cannot add a message or make a whole new design. The built page shows the saved version, not later edits.
