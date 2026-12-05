# GROS-CHAT-012 — Preserve assistant table values

The live MCP activation check confirmed a saved, matched account authorization. Its flow-list reply exposed a separate renderer defect: resource names containing literal pipes became extra Markdown cells, and rendering only the header's column count silently discarded the rest.

The table parser now recognizes escaped literal pipes and inline code spans. If a generated row still has more cells than its header, it renders all values in one spanning cell rather than guessing column assignments or discarding data. Existing saved replies benefit without regeneration. The assistant prompt also requests escaped literal pipes and preserves complete resource names.

Two regressions cover complete names/status alignment and lossless overflow. React text rendering and HTML safety are unchanged. No schema, provider defaults, credentials or account actions change. Hosted checks and production display verification are pending.
