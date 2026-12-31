# AUTO-PROMPT-001: the Autopilot prompter

Status: built, checked with sample data only. Merge state: see the pull request.

## What it does

- Admin > Autopilot has two lists. **Industries**: what Autopilot is told about each kind of store, one for each of GROS's 17 industries and one for every other store. **Campaign strategies**: ten to start with, each with a line on when to use it and what Autopilot does then, for every store or only some industries.
- A super admin edits, switches off, copies and adds prompts, and puts an original back. A plain admin can look. Every change is in the admin log, and every saved text is kept: Earlier versions brings one back.
- An own industry (coffee, say) has words. A store is in it when its own description has one of them, and then it wins over the wide industry.

## How Autopilot reads it

`readAutopilotPrompts(service, { industry, words })` in `features/autopilot-prompts/read.ts`, with the `key` (as `industry`) and `words` that `industryFrom` gives. It answers `text` (ready to add to the planner's instructions), `version` (a hash of the text), the industry, and the strategies with their keys. The planner names one key per campaign. A failed read throws: a plan is never made on other prompts than the admin's.

- 12 strategies a store at most: those for its industry first, then an admin's own by name, then GROS's. The page marks one that is left out for some stores.
- The text ends by saying that it never wins over the owner's rules, maximum discount, codes, closed days and limits. Code must enforce those; a prompt cannot.

## Where

- `features/autopilot-prompts/`: `originals.ts` (GROS's own words), `library.ts` (checks, matching), `read.ts`.
- `features/admin-console/autopilot-prompt*`, `app/(admin)/admin/autopilot/`.
- Migration `20261231235800_autopilot_prompts.sql`: two tables (the prompts and every saved text) and two super admin commands. Stores cannot read them.

## Contract changes

- None to existing code. `lib/supabase/database.types.ts` is not regenerated, as in FLOW-TEMPLATES-001.
- Prompt library: these are per-run inputs of the planner, not an agent, so they have no entry of their own. The planner (`autopilot-planner`, the Autopilot chat task) must have one; the page links to it once it exists.

## Left

- A deleted own prompt keeps its texts in the database, but the page cannot bring it back.
- Nothing reads the prompts until the Autopilot planner is merged.
- Not tried with live AI, so how well the first words work is unknown.
