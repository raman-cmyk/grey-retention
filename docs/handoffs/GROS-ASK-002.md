# GROS-ASK-002: GROS understands what he asks for, in the other chats

- Status: review
- Branch/worktree: `claude/project-thread-u0d2yc`, after GROS-ASK-001
- Owned paths: `popupChatTool` and `tool` in `features/popups/{editor-chat,edit-agent,edit-action,tools}`, `features/gros/owner-words.ts`, `update` on a campaign in a month plan
- Request: the owner's "what is wrong with GROS's AI everywhere" (29 Dec). The coordinator asked for the popup chat and Ask GROS fixes, and a proper look at Plan my month and sequences.
- Delivered:
  - **Popup chat:** a control opens by itself only when he asks for nothing else ("change the photo"). Everything else goes to the AI whole, which edits what it can and names the control (`tool`) when only he can make the change.
  - **Ask GROS:** a draft for Klaviyo may name the delivery date he stated in that conversation. Read from the messages of the person who confirmed the work; the latest one about orders counts; "next Friday" becomes its date; a send date, a count, a question or a "not" is no delivery date, and his words confirm no refund or free shipping (`ownerDelivery`). If they can't be read, the brand facts decide as before.
  - **Plan my month:** a campaign can be `update`, news that sells nothing. Its Review draft opens as a text email without a product.
  - **Sequences:** two problems found, not changed here: launch details over 300 characters can't be saved, and the product and code he types are asked again. The sequence task turns that step into a GROS chat and fixes both.
- Changed contracts: optional `tool` on `popupEditOutput` and the `editPopup` answer; optional `update` on `campaignPlanSchema`; `workPreflight` takes the work id. Migrations: none.
- Prompt library: `popup-editor` 2026-12-29.1, `gros-assistant` 2026-12-29.3, guide updated.
- Tests: `editor-chat.test.ts`, `edit-agent.test.ts`, `owner-words.test.ts`.
- Known issues: checked with made-up AI answers, not the live model. The words of an `update` campaign in a month plan are written by GROS; the owner sees and can change them in setup before he builds. A popup request that used to open a control for free may now use credits.
