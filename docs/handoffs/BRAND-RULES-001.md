# BRAND-RULES-001: the owner's do's and don'ts

- **Status:** built, waiting for the owner's OK to merge
- **Task:** a Do's and don'ts part per brand, fed by what the owner says in chat. A wish for one email stays with that email. A lasting one ("never use this wording") can become a hard rule: GROS offers it, rarely, and only the owner's yes saves it.
- **Owned paths:** `features/brand-rules/`, `app/(gros)/brand/rules/`, `supabase/migrations/20261231220000_owner_rules.sql`, `supabase/tests/owner_rules.test.sql`, `tests/e2e/brand-rules.spec.ts`

## How it works

- **Storage:** `agent_memory_rules` with the new source `owner_rule` and `blocked_words`. Owner-only commands `save_owner_rule` and `edit_owner_rule`; Remove is the existing `retire_memory_rule`. At most 40 in use. "Only this time" is kept as a retired row, so GROS does not offer it again.
- **Brand, Do's and don'ts:** two panels. Words in quotes in a don't become blocked words.
- **Offering a rule:** `ruleInstructions` (`features/brand-rules/rules.ts`) is added after the instructions of `gros-assistant`, `flow-talk` and `live-flow-edit` as prompt context, so their versions and the admin's edits stay. The model must quote the owner; `ruleOffer` drops the offer when the quote is not in his latest message, or when he has, turned down or (in the main chat) was offered that rule.
- **Where it can show:** Ask GROS, Send an email, the chat beside a built flow and the live flow edit chat.
- **Following the rules:**
  - Every `runAgent` agent reads them first, above the lessons and outside their limit of 20.
  - Claude's connector gets them as `owner_rules` (`brandWritingContext`, editorial context). Changing a draft in chat gets them too.
  - Blocked words join `facts.bannedPhrases`, which the copy checks refuse in code, in campaigns and flows. The live flow edit chat leaves out a change that brings one in (`live-edit/blocked.ts`).
  - `ownStoreSource` throws when the rules cannot be read, so no email is built without them.

## Contract changes

- `Store.ownerRules`, `ruleSourceSchema` (`owner_rule`), `decisionSchema.rule`, `answerSchema.rule`, `SendLine.rule`, `FlowAnswer.rule`.
- Learned, Home's learned list and the weekly report leave `owner_rule` out.

- Generated database types were not regenerated (stale on main); the new column and commands are read through the untyped client.

## Limits

- Only exact words are blocked by code. Any other rule is an instruction the AI is told to follow.
- Not tried with the live AI: how rarely it really offers a rule is not measured.
- Emails already made, and live flows, are not changed by a new rule.
- A reference email that is being made when a rule changes stops and asks to start again, as after any brand change: it never finishes on old rules.
- The popup chat follows the rules but does not offer new ones.
- A standing highest discount stays in Brand, Offers.
