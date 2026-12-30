# GROS-PRIV-001: private chat replies stay out of the AI run log others can read

- **Status:** built and checked locally, not merged
- **Task:** a reply from someone's private Ask GROS chat must not be readable by another member of the workspace through `agent_runs`.
- **Owned paths:** `supabase/migrations/20261231234000_private_run_output.sql`, `supabase/tests/private_run_output.test.sql`

## What was wrong

Confirmed on the local database with the seeded owner and admin of one workspace: `chat_messages` gave the other person 0 rows, but `agent_runs.output` gave the full reply. It worked in both directions. No screen showed it; it needed a direct API call with a normal owner or admin sign-in.

Three agents can write text from a private chat there:

- `gros-assistant`, the reply itself (`turn:<turn>:<step>`)
- `reference-email-replicator`, an email rebuilt from a chat (`replica:<turn>:<attempt>`, `features/email-replica/run.ts`)
- `figma-exact-reference-clone`, a Figma design started from a chat (`figma-exact:<job>:part:<n>`, `features/figma-design/plan-job.ts`)

## The fix

One migration takes the `output` column away from `authenticated`. Owners, admins and operators still read the other columns they could read before (agent, model, verdict, time). Only the service role reads what an agent wrote.

- **Why not only stop storing `gros-assistant` output:** that leaves the two email agents and every row that already exists, and a new chat agent would leak again.
- **Existing rows:** covered at once by the same change. Nothing is deleted.

## Who reads `agent_runs`

| Reader                                             | Reads `output` | Client                                                    |
| -------------------------------------------------- | -------------- | --------------------------------------------------------- |
| `features/figma-design/clone-analysis-recovery.ts` | yes            | service role (`app/api/internal/figma/clone`)             |
| `features/figma-design/clone-agent-recovery.ts`    | yes            | service role (same route)                                 |
| `features/figma-design/clone-object-runtime.ts`    | yes            | service role (same route)                                 |
| `features/operations/pipeline-watch.ts`            | no             | service role (`app/api/internal/watch`)                   |
| `features/onboarding/strategist-run.ts`            | no             | service role (`app/api/internal/onboarding/readers`)      |
| `features/email-replica/v9/campaign-storage.ts`    | no             | filters on `detail` and `cost_micro`, already server only |

The admin AI cost page no longer reads this table (`20261210105218_ai_cost_reporting.sql`). No reader uses a member's own client for `output`, so no reader changed.

## Contract changes

- `agent_runs.output` is service role only. A future screen that shows an agent's output must go through a server command that checks who may see it (for a chat: `private.chat_visible`). Never grant the column again.
- Generated types do not change: column rights are not part of them.

## Limits

- Private replies are still stored in the log, where only the server can read them.
- **A different, smaller leak stays open and needs its own task.** When the owner answers "Only this time" to a rule GROS offers in a chat, `save_owner_rule` keeps a retired row in `agent_memory_rules`: `why` holds his exact words from the chat (up to 300 characters) and `rule` the offered rule. `memory_rules_member_read` lets every active member, staff too, read it through the API.
- A member can still see that a chat turn ran (`caller_key`, time, model), not what it said.

## Merge note

Open pull requests 1169 and 1171 both use `20261231233000`. If one of them merges first, this number still sorts after it. If this one merges first, both must take a newer number. If anything newer than `20261231234000` reaches `main` first, rename this migration before merging.
