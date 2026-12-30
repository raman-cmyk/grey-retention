# CAMP-UX-017 — Email previews: narrower before scheduling, taller on Approve

- Status: review
- Branch/worktree: `claude/project-thread-73deer`
- Owned paths: `features/email-replica/campaign-modal.tsx`, `campaign-modal.css`, `app/styles/campaign-window.css`
- Owner request (30 Dec): make the email design images smaller in width (Ready to schedule), and make both emails taller (Approve).
- Delivered: in Ready to schedule and the other Klaviyo steps the email is 440px wide (was 600) with room around it, and the window is 960px wide. The window of one sent, scheduled or draft campaign on `/plan` shows its email at the same size. On Approve both emails run down to the bottom of the window, because the Approve button now sits under the chat instead of in a row of its own.
- The email itself does not change: only the preview is scaled. It still loads at 600px, so it never switches to its phone layout.
- Changed contracts: none. Migrations: none.
- Tests: opened with sample data at 1470×775, 1470×717, 1280×620, 1600×1100, 900×800 and 760×800; Approve stays in view at each size, also with the subject fields open.
- Known issues: not opened with a real campaign. The full results page of a campaign keeps its larger email.
- Next consumer: none planned.
