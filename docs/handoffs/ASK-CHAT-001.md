# ASK-CHAT-001: Home and Ask GROS as one chat with the person who runs the campaigns

Status: merged in PR 1241 (2 January 2027); ASK-CHAT-002 below follows the owner's first look. One migration: `20270102000200_autopilot_second_try.sql`.

## What the owner asked (2 January 2027)

- No Manual switch in the chat.
- Past chats in view.
- The chat must feel like talking to the one who runs his campaigns; fewer buttons and windows.
- Then, with a picture of the whole Home page: the look of Home is bad.
- Then: too many words. Do more in the backend, take over, do not bother him; GROS explains Autopilot as a process and checks things himself.

## Built

- **Home:** the chat is first and fills the screen. Past chats left, "Coming up" right, below it What GROS needs, Last 30 days and the Klaviyo bill. With a draft to answer, the email is big on the left and the chat is the 390 px column.
- **Gone:** the Autopilot / Manual switch in the chat (it stays on Campaigns), the green "Let GROS run your campaigns" banner with its brand window (Autopilot replaced it), the quick starters and their windows, the "Replace your current draft?" window.
- **Five steps instead of a story** (`features/autopilot/process.ts`): read, check, plan, make, send, each with where it stands. A missing thing (Claude, a segment, products) shows at "Check your store" with the link that fixes it.
- **One question:** "Shall I take over?". Yes is the existing `finish_autopilot_review`: his old drafts are not sent. "Show me the drafts" still goes through them one by one, and only there an old draft can be called final. After the last one GROS goes on without asking.
- **A failed email is made again by GROS**, twice at most, before he hears about it: `remake_autopilot_emails` (worker only, under the lease) for the reasons in `worthAnotherTry`. It uses AI again, so it costs credits again. A design by his own Claude is not repeated this way.
- **Shorter:** GROS answers in about 35 words unless he asks for more, What GROS needs shows three things, the Klaviyo bill is one sentence.
- **Autopilot in the chat:** the header says "Autopilot is on" with "Turn off", asked once more in place. Turning it off never sends anything.
- **Orders in words:** the model may return `pilot` (`features/autopilot/pilot.ts`): final, keep, skip, change, move, stop, undo, finish, drafts or off. The browser of the owner who asked carries it out, once, with his own login, and the reply shows what was done. `final` and `finish` let emails go out: they run only on a plain yes that code checks (`plainYes`), otherwise he gets one button. The database still checks the version he saw.
- **Honest words:** where the plan stands and when GROS looks again; the saved reason for an email that could not be made; no Klaviyo code in names; a whole brief is no longer shown as a name. A visit of the worker that is late starts when he looks at the page.
- **Last 30 days** counts the sent cards of the calendar, so it no longer says "nothing was sent" beside a sent campaign.

## Contracts

- `decisionSchema` and `answerSchema` have `pilot`. Old answers stay valid. Prompt version `2027-01-02.2`; library guide updated.
- `AutopilotView` has `steps` (not `study` any more), `status`, `upcoming[].designing` and `.ready`; `autopilotView` takes `run`, `reasons` and `remaking`.
- `homeDashboardRead` returns only `performance`. `HomePromptProvider`, `BrandSetup` and `automationBrands` are removed.

## Owned paths

`features/autopilot/`, `features/gros/`, `features/home/`, `app/(gros)/home`, `app/(gros)/gros`, `lib/plain-subject.ts`, `supabase/migrations/20270102000200_autopilot_second_try.sql`.

## Not done, not tried

- Not tried with live AI, a real Klaviyo or a real Claude design.
- A design changes in its own editor; GROS opens it when he asks for a change.
- Planned campaigns can be stopped by words, not moved.

## ASK-CHAT-002 (2 January 2027, no migration)

The owner, with a picture of the live Home: the calendar looks bad, and Past chats should show only the Autopilot chat and the like.

- **Past chats:** Autopilot is the first one (the new chat with its steps). Below it only chats held in Ask GROS. Chats a campaign window began (Plan my month, Send an email, a launch) carry that window's words in their first question; `askReadModel` leaves those out. They still open from their campaign, and GROS still finds them when asked about earlier chats. Nothing is deleted.
- **Coming up:** by week (`features/autopilot/weeks.ts`), the day as a calendar number on the left, the whole row opens the email, "Stop" shows on the row he points at.
