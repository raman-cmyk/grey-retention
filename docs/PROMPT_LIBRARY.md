# GROS prompt library

Owner request: 9 December 2026. Task: GROS-PROMPTS-001.

The admin sidebar’s **Prompt library** opens `/admin/prompts`. It lists 31 instruction templates, grouped by workflow, with keyword search. Every template has its own page with its current base instructions, execution guide, source locations and saved versions. This extends the existing ADM-PROMPTS storage and permissions; no migration is needed.

## Editing

1. Find the workflow or search for the task, such as copywriting or competitors.
2. Open the prompt. **How it works** describes its trigger, inputs, output and added context.
3. Open **Edit instructions**, add domain knowledge and inspect **Preview template**. This is a local instruction preview, not a model test and not a complete customer-specific request.
4. **Save and use** creates a version and activates it for future runs across stores. Runtime caches refresh within one minute. Existing/in-flight outputs are not regenerated.
5. Read saved versions, return to a compatible version or use **Back to code**. Version history and admin audit events remain intact.

Platform admins can read; super admins can save or change active versions. The form supplies both the code version and the active-version ID it displayed. Stale code is refused by the action; conflicting active edits are refused atomically by the existing database command.

## Execution

- Static agents: `runAgent` resolves an edit by `promptKey ?? name`, and only when its code version matches. It then appends generated instruction context, the requested brand book, learned rules and the task. Structured output validation, budgets and authorization remain authoritative.
- Copywriters: the adaptable and fixed-reference writers have separate editable bases. The fixed section sequence, missing-material restrictions, brand language and retry guidance are generated per run and preserved after edits. Both continue to use copywriter learned rules and agent-run totals.
- Letter writer: its editable base is independent from generated email-kind constraints, founder voice, brand examples and industry reading rules.
- Whole-email critic: uses `design-critic-email` for prompt selection while retaining `design-critic` for shared learned rules/run history. It no longer points admins to a section critic with an incompatible code version.
- Direct AI requests: an internal `PromptReference` identifies the template and generated context. `runAi` resolves it through the existing service-only cached prompt reader before estimating/reserving spend. Provider HTTP bodies include the resulting system instructions, never this internal metadata. The direct section-label result carries its effective prompt version.
- Email rewrite worker: resolves its prompt before constructing and pricing the request and records the effective version in `begin_email_dispatch`. Sample mode remains deterministic.
- Tier choices remain available where supported. Readers/taggers with caller-selected tiers and direct workers keep their configured model behavior; the UI does not offer unsupported tier changes.

## Coverage and code rules

The inventory includes brand readers, strategy planning, copy and text writing, content locking, visual design and inspection, competitor classification/tagging/reporting, Ask GROS pasted-email rewriting and the reference-email replication agent. `features/admin-console/prompt-inventory.test.ts` checks source agent definitions and direct request builders against the registry. Every AI implementation must include its registry entry, execution guide and runtime edit wiring before release; this is part of building the feature, with no manual admin registration by the owner. Source-coverage tests reject omitted or unknown template keys and continue to work as the catalog grows. See the repository-wide rule in `AGENTS.md`.

Arithmetic, audience calculations, offer eligibility, send permissions, schema validation, retries, HTML assembly and deterministic popup adaptation are code. They have no editable AI prompt. The library says so instead of presenting invented prompts for these paths. Direct workers and shared variants are labeled separately from independent agent-run totals.

The admin screen never loads a customer's completed prompt or private run inputs. Source instructions and schema information come from code; brand-specific values are injected only during authorized execution.
