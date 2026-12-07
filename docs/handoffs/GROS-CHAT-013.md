# GROS-CHAT-013 — Complete chat workflows

The owner asked for the remaining central-chat work after API/MCP connection management, then requested a simpler, higher-contrast page and attachments.

The conversation now has one message input with attachment and send controls. Workspace context, the keyboard hint, repeated navigation links and repeated follow-up chips are removed. Three concise starter shortcuts remain. Sources are disclosed on demand. Image paste and file drop work alongside the file picker, with upload progress, removal, retry and retained failed submissions.

PNG/JPEG/WebP, bounded PDF, CSV/TSV, TXT/Markdown, JSON and HTML-as-text are private conversation inputs. Signatures, sizes, UTF-8, CSV structure and PDF page metadata are checked. CSV summaries and typed queries operate on all parsed rows, preserving missing values and source units; personal identifiers are counted rather than listed. Files are atomically bound to the initiating actor's saved turn, and reads preserve tenant and private/shared chat boundaries.

Additional account readers discover the current MCP tool schemas and inspect messages, templates, flow actions, segment rules/counts, catalog, brand inputs and reports. A fixed independent allowlist controls authority. Large resources preserve complete JSON with explicit omissions, and nested tool schemas can be read by JSON pointer. Native account readers and semantic analytics remain available.

Campaign, flow, segment, email, form, calendar, audit and report proposals become saved work. Owners can edit, inspect versions, restore a prior revision as a new one, download or refine the work in chat. New draft creation requires review of the exact stored version and an owner confirmation. The worker rechecks brand/offer guards, connection, permitted operation and server write locks, then saves intent before dispatch. Created IDs and read-back verification remain inspectable. Timeouts or lost responses never trigger an automatic repeated mutation.

New draft creation does not authorize sending, scheduling, publishing, live-object edits or customer consent changes. The existing server write lock requires a separate explicit owner instruction to release; connecting an API key or authorizing OAuth does not release it. Application code implements the gated path and leaves deployment settings unchanged.

Migrations are numbered 119/120 on this branch and must be rechecked under D24 immediately before merge. Database tests cover privacy, ownership, version conflicts, duplicate confirmation, leases, unknown outcomes, file binding and scoped model reads. Final hosted checks and deployment evidence are recorded in the PR validation record. Source fixtures are synthetic; account-specific comparisons and results are not retained here.

## Inline draft persistence follow-up

The worker saves every typed inline email as a proposal when proposal is absent, before storing the answer. Complete explicit proposals are preserved. The generated saved-work ID is retained alongside inline copy in follow-up context. Regressions cover missing optional proposal, save failure, explicit proposal preservation and context retention. PR #712's release checks passed; this correction requires hosted checks and a live saved-work verification before completion. No live Klaviyo mutation or write-lock change is authorized by this correction.

## Final release verification

PR #713 deployed as `358dd105` after full CI passed with 5,397 unit tests, formatting, lint, TypeScript and build. Live checks passed for saved-work creation/linking, edit persistence, version inspection, restore as a new version, refinement through chat and reopening the refined artifact. Live image paste/upload, image-content interpretation and reload retention also passed. The simpler chat layout is confirmed live. CSV upload/reload remains covered by automated browser checks; the manual CSV test is limited by browser download automation. Existing write locks remain in force and live Klaviyo mutations were not tested.
