# GROS-CHAT-012 — Preserve assistant table values

A flow-list reply exposed a renderer defect: resource names containing literal pipes became extra Markdown cells, and rendering only the header's column count silently discarded the rest.

The table parser now recognizes escaped literal pipes and inline code spans. If a generated row still has more cells than its header, it renders all values in one spanning cell rather than guessing column assignments or discarding data. Existing saved replies benefit without regeneration. The assistant prompt also requests escaped literal pipes and preserves complete resource names.

Two regressions cover complete names/status alignment and lossless overflow. React text rendering and HTML safety are unchanged. No schema, provider defaults, credentials or account actions change.

PR #710 is merged and deployed. Formatting, lint, TypeScript, 5,371 unit tests and the production build passed. A saved reply was reloaded in production and all table values remained visible without model regeneration. Broader browser-workflow results are recorded in the PR validation record.
