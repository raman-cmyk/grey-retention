# AUTO-WIN-001 — The Autopilot window and the Manual window

- Status: review
- Branch: `claude/project-thread-q33j15`
- Owned paths: `features/campaign-workspace/mode-windows/`, `CampaignModeControl` in `features/campaign-workspace/delivery-controls.tsx`
- Owner request (30 Dec 2026): turning on Autopilot opens one window, turning on Manual another, each saying what the mode is and what access it gives. The animation must be "top notch" and smooth, "especially the autopilot mode".
- **Merge after the Autopilot chat.** The window says that GROS reads past campaigns, goes through the drafts and then plans and makes campaigns by itself. That is what the chat task builds; `main` before it only schedules finished drafts.

## What it does

- A click on Autopilot or Manual opens the window of that mode. Nothing is saved until its main button; Close, Escape, a click outside and "Stay on …" change nothing.
- Autopilot: `setMode`, then `/home`, where the GROS chat goes on. On Home itself the page is read again.
- Manual: `setMode`, then the window closes. Coming from Autopilot it says that scheduled campaigns stay scheduled.
- A click on the mode that is already on opens the same window, without saving.
- A failed save stays in the window with the reason; the mode is read again so the next click is right.

## The animation

- Made in code: CSS 3D, no pictures, no new dependency. `scenes.ts` is a pure function of time (`frame(t)`), `motion.ts` the maths, `stage.tsx` draws. The words come on together with the scene (`beat`).
- Autopilot: the ring of the GROS mark rolls over the month, the sent emails stand up as it reads them, the owner says yes to two drafts, then the ring fills the rest and stops as the mark. The window opens out of the switch; after turning on, the ring opens over the screen.
- Manual: the same month, but the ring stands still and offers an email; the owner carries it to a day and schedules it.
- It plays once, never loops, and has Pause / Play again. With reduced motion only the last picture shows. This is the owner's own exception to the "minimal motion" rule in `docs/DESIGN_RULES.md`, for these two windows only.

## Contract changes

`CampaignModeControl` keeps its name and takes no props; it now needs the Next.js router. Migrations: none.

## Checks

`scenes.test.ts`, `delivery-controls.test.tsx`, `tests/e2e/campaign-backend.spec.ts`.
