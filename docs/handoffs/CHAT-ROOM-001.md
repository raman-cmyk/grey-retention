# CHAT-ROOM-001: more room in every GROS chat

- **Status:** done, parts 1 to 3
- **Asked by the owner:** 30 December 2026. "Have enough space for the chats", a small text bar like ChatGPT's, and when something big opens in a chat it goes on the left while the chat becomes a phone-width column on the right.

## Part 1: the shared pieces

- `components/ui/chat-bar.tsx` (`ChatBar`): one line high (52px), grows to 160px, then scrolls. No text of its own. Slots: `start` (round buttons, look `chatBarButton`) and `above` (files, chips).
- `components/ui/chat-split.tsx` (`ChatSplit`): `chat`, `panel`, `panelLabel`. Panel left, chat 390px right; without a panel the chat is centred at 760px. Fills its parent, stays mounted, stacks under 900px of its own width.
- `features/gros/composer.tsx` sits on `ChatBar`. The id `gros-message` and all accessible names are the same.
- No migration, no AI prompt, no change of a server contract.

## Part 2: every chat outside Plan my month and Autopilot

- **Send an email** (`send-chat.tsx`, `screen.tsx`): the designs and then the finished email sit on the left in a `ChatSplit`, the chat on the right. While an earlier answer is being changed the left side stays, but takes no clicks. Start over is a round button inside the text bar.
- **Launch a sequence** (`sequence-planner.tsx`): on Info and in Change the plan the message list is on the left and follows every answer. Before the main day is known it counts in days from it.
- **Flow chats** (`features/journey/flow-chat.tsx`): `ChatBar`, chat 390px wide from a 1400px window.
- **Approve step** (`features/email-replica/`): window up to 1320px, both emails share the room, the chat column is 390px and has no gray box around it.
- `ChatBar` styles name the bar, so field styles of a window around it do not leak in.
- Not here: the popup editor and the popup chat (the popup thread uses the same pieces), Ask GROS (after the Plan my month redesign has merged its `conversation.tsx`).
- Checked: `campaigns`, `journey`, `live-flow-edit` and `modal-buttons` in the browser on sample data, looked at in 1470 x 775 and the Approve step in 1280 x 620. Not tried with the live AI or a real store.

## Part 3: Ask GROS

- On `/gros` and on Home a written email, a plan or saved work opens left of the chat (`features/gros/beside.ts`, `beside-panel.tsx`). The newest one opens by itself, the chat keeps one line per thing that opens it again, and Close gives the chat its whole width back.
- Saved work is edited there with the existing `InlineCampaignWork`; the full page is one click away. Approve plan and Create work from the left too.
- Not on Home while Autopilot is on: that chat has its own left side. Not in the windows with an embedded chat.
- `ChatSplit` has `wide`: without a panel the chat takes the whole width.
- Checked with written answers and sample data in `tests/e2e/gros-beside.spec.ts` (1470 x 775 and 1280 x 620). Not tried with the live AI.

## Who owns what

- Plan my month and `features/gros/conversation.tsx`: the Plan my month redesign.
- `features/autopilot/`: the Autopilot chat.
- Every other chat: this task, part 2.

## Part 4: nothing squeezes the chat (2 January 2027)

The owner: "all the modals are suppressing the space which was meant for GROS".

**Status:** built. No migration, no contract change, no new AI prompt.

**Owned paths:** `features/email-replica/campaign-modal.tsx` and `.css`,
`features/email-replica/design-conversation.tsx`,
`features/campaign-workspace/screen.tsx` (place of the steps),
`features/campaign-workspace/sequence-planner.tsx` (place of Next),
`app/styles/campaign-modals.css`.

- Build and Approve steps of a campaign design: the chat has the right column
  alone, from under the title to the bottom. Who, When and Approve are one bar
  under the emails, with notices and "Use this draft" above it. When opens
  upwards.
- The Claude help (Open in Claude, Copy prompt, Setup) is under the progress
  of the design. The job number is no longer shown; it is in the prompt.
- No original email to show, or its picture does not open: the build takes
  that room, no empty third.
- All progress steps stay in view on a small laptop; the placeholder shrinks.
- While the email is built he can send a request. It is kept in the browser
  (session storage) and asked once, as soon as the design can be changed.
  Before, the chat invited him to write but Send did not work.
- The steps are beside the title in Send an email and in the design window.
- Launch a sequence: Next is under the plan, the chat has its column alone.

Checked and left as they are, because nothing squeezes them: Plan a month,
live flow chat, popup editor. Home and Ask GROS belong to ASK-CHAT-001.

**Limits:** not tried with the live AI or a real Claude build. A request
written while building is lost when he closes the browser tab. The blank
original in the owner's picture could not be repeated here: an original whose
own pictures do not load still shows as white.
