# FLOW-TEMPLATES-001: flow templates edited in the admin

Status: built, checked with sample data only. Merge state: see the pull request.

## What it does

- Admin > Flow templates lists the 29 templates of "Add new flow". A super admin edits the name, menu, messages, words, wait times and what Claude is told, hides or moves a template, uploads an own picture of an email design, puts an original back, or adds a template (new or as a copy). A plain admin can look.
- Stores see the changes in Add new flow. "Use this template" builds the flow from the admin's messages.
- A built flow keeps the messages it was built with. Later edits never change it.

## Rules kept

- A new template starts from one of the 22 starts GROS supports. What starts and stops a flow, and what is true for its reader, stay in `recipes.ts`. A new start needs code.
- A store has one flow of a kind, whichever template it came from.
- An uploaded design is only the example picture. The built email takes its look from the design pack. Never upload a real brand's design: Templates is GROS's own library (FLOW-LIB-001).

## Where

- `features/journey/template-library*.ts`: the card, its checks, originals merged with saved ones. A saved card that cannot be read falls back to the original.
- `features/admin-console/flow-template*`, `store-picture.ts` (shared with sequence cards), `app/(admin)/admin/flow-templates/`, `app/api/flow-templates/picture/[id]/`.
- Migration `20261231233000_flow_templates.sql`: `flow_templates`, `flow_template_order`, a private bucket, three super admin commands with an audit row, `journey_flows.template` and `.plan`.

## Contract changes

- `begin_journey_flow` has two more optional arguments, `template` and `template_revision`. The old four-argument call still works. It answers `PT409` with details `template` when the template changed after the owner saw it.
- `journey_flows_built` also returns `template` and `titles`. `flowStepSchema` has an optional `plan`.
- `lib/supabase/database.types.ts` is not regenerated: it was already far behind on `main`. The new code uses the untyped client, as sequence cards do.
- No new AI prompt: the goal and the way to write it reach Claude through the existing flow email and flow text briefs.

## Left

- Replaced pictures stay in storage.
- Not tried with a real store or live Claude.
