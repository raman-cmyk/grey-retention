# GROS-PRIV-002: declined rules and the owner's chat words stay private

- **Status:** built and checked locally, not merged
- **Task:** the owner's words from a private Ask GROS chat must not be readable by other members of the workspace through `agent_memory_rules`.
- **Owned paths:** `supabase/migrations/20261231235500_private_owner_rules.sql`, `supabase/tests/private_owner_rules.test.sql`, `features/brand-rules/store.ts`, `features/brand-rules/actions.ts`; small changes in `features/gros/worker.ts`, `features/gros/store-reads.ts` (one export), `features/journey/actions.ts`, `features/journey/live-edit/actions.ts`; one more case in `tests/e2e/brand-rules.spec.ts`

## What was wrong

Confirmed on the local database with the seeded owner (001) and staff (005) of one workspace. The owner answered "Only this time" to one offered rule and saved another. Staff, the team admin and a platform operator could read:

- the declined rule and the owner's exact words;
- the owner's exact words behind the **saved** rule. No screen ever showed them, to the owner either.

No screen showed any of it; it needed a direct API call with a normal sign-in.

A second way was in the app itself, found by reading the code (not tried with a live model): the Ask GROS worker reads with the service role and put the declined rules in the prompt of **every** member's chat, and of shared chats. Staff could ask GROS for them, or read them in a reply in a shared chat.

## The fix

1. **Who reads a rule:** a declined or removed `owner_rule` row is read only by the person who declined or removed it (`retired_by`), and by the server. Not by "the owner" as a role: a store can have a second owner (super admin only), and a private chat belongs to one person.
2. **The exact words are not stored any more**, for a no or a yes. `save_owner_rule` still takes `said` and ignores it, so the app that is live during the deploy keeps working. The app now sends an empty one.
3. **The chats ask per person:** `readTurnedDown` and `rulesForChat` need the person in the chat, so a service-role read gives nobody another person's declined rules. In Ask GROS the model is told of them only in that person's own private chat (`privateChat`, the check the calendar uses). In a shared chat only code knows them: it still drops the same rule, whatever its case or punctuation.

**Saved rules, not a product choice:** the rule itself stays visible to the team, as the owner chose. The words behind it had no reader at all, so removing them changes nothing anyone can see.

**Rows that already exist:** the new read rule covers them at once. The migration also empties `why` on every `owner_rule` row. This cannot be undone. For Ask GROS and Send an email the words are still in the owner's own chat; the flow chats never saved them anywhere else. No rule is deleted, and `revision` and `updated_at` stay.

## Who reads `agent_memory_rules`

| Reader                                                              | Reads                                       | Client                               | Change                 |
| ------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------ | ---------------------- |
| Learned page, `learnedRows` and `weeklyLearningFor` (weekly report) | learned rules, never owner rules            | member's own                         | none                   |
| Home, `learnedRows`                                                 | learned rules, never owner rules            | member's own                         | none                   |
| Learned, Unpin (`stillUsed`)                                        | one learned rule                            | owner's own                          | none                   |
| Brand, Do's and don'ts (`readOwnerRules`)                           | rules in use, no `why`                      | member's own                         | none                   |
| Saved chat, answers to offers (`readRuleAnswers`)                   | key and status                              | member's own; the card is owner only | see Limits             |
| Flow chat and live flow edit (`rulesForChat`, `readTurnedDown`)     | in use, and turned down                     | owner's own                          | asks per person        |
| Ask GROS worker (`rulesForChat`)                                    | in use, and turned down                     | **service role**, any member's chat  | asks per person        |
| Ask GROS tool `learned` (`learnedRows`, `readOwnerRules`)           | learned rules; owner rules in use, no `why` | service role                         | none                   |
| Email and onboarding (`readOwnerRules`, `rulesToWrite`)             | rules in use, no `why`                      | service role or a member's own       | none                   |
| Every agent (`SupabaseMemoryStore.rulesFor`)                        | active rules                                | service role                         | none: leaves `why` out |
| Learning jobs (`learnFromResults`, `learnFromRejections`)           | their own sources                           | service role                         | none                   |

No admin screen and no view reads the table.

## Changed contracts

- `readTurnedDown(db, { tenantId, userId })` and `rulesForChat(db, { tenantId, userId })`: the person is required; a signed-in request context can be passed as it is.
- `save_owner_rule` ignores `said`. Do not store chat words in this table again.
- Generated types do not change.

## Migrations

`20261231235500_private_owner_rules.sql`. The newest on `main` is `20261231233000`; open pull requests 1173 and 1169 use `20261231234000` and `20261231235000`. This one sorts after both. If anything newer reaches `main` first, rename it before merging. If this one merges first, those two need a newer number.

## Verification

Local only, on fake providers, 30 December 2026.

- `pnpm verify`: passed (10,810 unit tests, build). Run as CI runs it: with the packages of `workers/figma-proof` installed, and without `AI_DEFAULT_PROVIDER`. The Claude settings of this repository force that variable to `fake`, and then `features/figma-design/clone-agent-estimate.test.ts` fails, on `main` too.
- `pnpm supabase:reset`, then `pnpm test:db`: passed (188 files, 7,682 assertions).
- `pnpm test:e2e`, the full browser suite, in a cloud container with `CI=1`: 144 passed, 1 failed, 1 passed on its second try (`setup.spec.ts`, UI-ONBb). `brand-rules.spec.ts` passed, with the new "Only this time" part. The 8 `scheduled-sweep` tests did not start in that run; run on their own, all 8 passed.
- The one failure is `tests/e2e/inbox-render.spec.ts`, INB-002b: it expects `/redirect.png` to be asked for once and gets 2. It fails the same way on untouched `main` in the same container, so it does not come from this change. The cause was not found.
- By hand, on the local API with a signed-in token each: staff, team admin and operator read only the rule in use, without words; another store reads nothing; the owner reads both.
- By hand, for rows that already exist: two rules saved by the old function, then the migration. Both quotes were gone, a learned rule kept its reason, and no revision changed. No automatic test covers this step, because every test starts after the migration.

## Limits

- **Shared chats:** GROS does not offer the owner the same declined rule again there, but it can offer one that says the same in other words, because the model is not told.
- **Two owners in one store** (rare: only a super admin adds a second one). Each owner's no is their own:
  - GROS can offer the second owner a rule the first one turned down, when that person says it too.
  - When both answer the same offer in a shared chat, only the first answer is stored. The second owner's card shows its buttons again after a reload, and GROS can offer that person the rule again.
  - When one owner removes a rule the other saved from a chat, that chat's card shows its buttons again. "Save as a rule" then says it was answered already; the rule can be added again on Brand.
- The offered rule and the quote stay in the chat message itself, under the chat's own rules: private, or shared by its owner.
- The model's reply, with the quote in it, is also in `agent_runs.output`. That is GROS-PRIV-001 (pull request 1173), not merged when this was written.
