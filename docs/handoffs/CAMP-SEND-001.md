# CAMP-SEND-001: Send an email is a chat with GROS

- Status: review
- Branch/worktree: `claude/project-thread-moq2ig`
- Owned paths: `features/campaign-workspace/send-brief.ts`, `send-chat.tsx`, the `sending`/`guided` parts of `screen.tsx` and `setup-panel.tsx`, `searchTopicDesigns` in `design-search.ts`
- Owner request (29 Dec): the window acted like a calendar chat. It must clarify the brief, confirm products and offer, show designs, let him choose one, check both together, build, then approve. Later the same day, about a first version with a form: "it should have started with the gros chat first" and "modals and all appear in the chat".
- Delivered: for the workspace owner the window is one GROS chat. GROS asks one thing at a time (what for, products, offer, words, who, when) and each choice is a card in the chat. The designs, the Check step and the build handoff are cards in the same chat. Every earlier answer has Change. Nothing is preselected except the day and 10:00, and those he confirms.
- Typing: his words go to the existing GROS assistant with the question on screen, his answers and the store's lists. GROS returns `campaignUi` type `email`: only what he said, in the store's own names. The app matches it to real products, codes and audiences, fills the cards in, and he still confirms. A typed answer to the question on screen counts as his answer. Without AI the cards work by themselves.
- Saving: nothing is saved as a campaign before he presses a build button. The worker drops any draft, proposal, replica or action from a reply in this chat. Typed messages are saved as a GROS chat, like any other. One request id and one row are kept, so there is never a second campaign. Closing the window keeps the chat until the page is reloaded.
- Text email: a link under the designs, then no design step.
- Still a separate window: following the build and approving the finished email (`ReferenceCampaignModal`).
- Other ways in: "Use again" is left to CAMP-REUSE-001. An audience idea that is not a Klaviyo segment yet, and staff, still use the older chat.
- Prompt library: `gros-assistant` base changed, code version `2026-12-29.1`, guide updated. If an edited version is in use in the admin, it does not have the new rule until it is updated; the cards still work.
- Changed contracts: `campaignUiSchema` has a third type `email`; `CampaignSetupPanel.guided`; `StealSteps.text`, `StealCheck.steps`, `StealHandoff.steps`, `DesignFinder.topic`/`action` (optional). Migrations: none.
- Tests: `send-brief.test.ts`, `screen.test.tsx`, `setup-panel.test.tsx`, `design-search.test.ts`, `worker.test.ts`, `tests/e2e/modal-buttons.spec.ts`, `tests/e2e/campaigns.spec.ts`.
- Known issues: how well GROS understands typed words is not tried with the live AI model. Checked with made-up products and emails, not a real store. A reload before building starts over.
- Next consumer: "What to send next" opens step 2 with a complete brief (`{ ...newSend, step: 2, answers, products }`).
