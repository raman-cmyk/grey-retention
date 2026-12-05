# GROS-INS-010 — Focused brand management

Status: review. Branch: codex/manage-followed-brands.

Remove Brands like yours from Manage brands at the owner's request. Keep the section focused on followed brands: compact rows with readable names/domains, meaningful collection status, a clickable email count and an owner-only Unfollow action. Put one compact Add a brand website form beside the list; it stacks below on narrower screens. Bound the list height so managing ten brands does not make the panel take over email browsing. Preserve action answers, field validation, follow limits and staff access.

Remove the suggestion cards and their redundant Hide/Follow controls from this panel. The existing Your niche email collection and its data/approval rules remain available. No data model, provider, collection loading or permission changes.

Validation: all 46 focused screen/form checks pass, along with typecheck and focused lint. The browser journey now expects Unfollow and the absence of Brands like yours. Production build and CI complete the release checks; visually inspect the expanded section and its email-count navigation after deployment without following or unfollowing real brands.
