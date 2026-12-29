# CAMP-SEND-001 — Send an email is guided

- Status: review
- Branch/worktree: `claude/project-thread-moq2ig`
- Owned paths: `features/campaign-workspace/send-brief.ts`, `send-guide.tsx`, the `sending`/`guided` parts of `screen.tsx` and `setup-panel.tsx`, `searchTopicDesigns` in `design-search.ts`
- Owner request (29 Dec): the window acted like a calendar chat. It must clarify the brief, confirm products and offer, show designs, let him choose one, check both together, build, then approve.
- Delivered: for the workspace owner the chat is replaced by questions (what for, products, offer, words, who, when, format). Nothing is preselected except the day, 10:00 and Designed email. The next step stays locked and says what is still needed. Step 2 shows designs for that kind of email and he must pick one. Step 3 is the existing Check without its chat, because that chat saved separate work next to the campaign. Finished steps are the way back, with every change kept.
- Saving: Describe, Pick a design and Check save nothing. A designed email is saved when he presses a build button, a text email when he presses Set it up. One request id and one row are kept while he goes back and forth, so there is never a second campaign. Closing the window keeps the answers until the page is reloaded.
- Other ways in: "Use again" for an email without a design opens the same steps with that email's products, offer and audience. An audience idea that is not a Klaviyo segment yet still opens the chat, because only the chat can find a segment for it.
- Text email: no design step, so four steps.
- Chat: staff, and one-email chats that already exist, still use the chat. Its opening context now says one email, no calendar, ask first, no invented offer. This is run context, not a stored prompt base, so there is no new prompt library entry.
- Changed contracts: `CampaignSetupPanel.guided`, `StealSteps.text`/`onStep`, `DesignFinder.topic`/`action` (all optional). Migrations: none.
- Tests: `send-brief.test.ts`, `screen.test.tsx`, `setup-panel.test.tsx`, `design-search.test.ts`, `tests/e2e/modal-buttons.spec.ts`, `tests/e2e/campaigns.spec.ts`.
- Known issues: checked with made-up products and emails, not a real store. A reload before building starts over.
- Next consumer: "Make Use again its own modal" can start from `sendSeed`.
