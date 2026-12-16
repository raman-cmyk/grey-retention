# Campaigns workspace

Continues PR #838. The owner supplied a 24-screen Campaigns HTML with calendar, creation and delivery examples. The authenticated Campaigns path is `/plan`.

| Attachment screens                                          | GROS behavior                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Calendar, List, campaign panels and New                     | Switch between the month calendar and a chronological list. Open any campaign shown, including campaigns hidden behind a crowded date. Use New to start one message, a sequence or a reference-based email.                                                                                 |
| Designed, scheduled and sent panels                         | Preview available saved content and dates. Existing owned scheduling and pullback commands retain provider confirmation. Sent cards use real cached Klaviyo results and open the provider report. Use again starts a new setup with the available campaign choices.                         |
| Opportunity finder                                          | Request a current customer read, filter real findings, see each audience rule and open its campaign planning path. Counts use the available history. Stale or incomplete findings require refresh before building.                                                                          |
| Sequence pick, intensity, info, designs and done            | Choose a playbook, cadence and anchor date, then review the actual message mix. Designs come from permitted library references and can be replaced. Pass choices into the durable setup for products, audience and approval. Persisted plan indexes remain compatible with existing setups. |
| One-message chat, suggestion, setup, design browse and done | Enter a brief or select an idea. Review a suggested message in the saved setup. Confirm the format, audience, dates, products and any chosen reference before creating a draft.                                                                                                             |
| Reference pick, questions, setup, section picker and done   | Open actual followed-brand content, choose a purpose and an approved offer, then build an adapted draft. Add or remove sections at measured positions. Review edits in the preview and download the same version. Swap opens a new setup using an alternative design.                       |
| SMS and resend                                              | SMS drafts are exported to the brand's own Klaviyo. The brand reviews consent and quiet hours and schedules there. Resending to non-openers uses Klaviyo's original-campaign follow-up workflow. Sequence slots that require non-opener data stay out of general email batches.             |

The attachment's store names, dates, audience counts and revenue are illustrative. GROS uses connected account and library data. Campaign playbook dates are relative to the selected anchor and the store timezone. Drafts become scheduled only after the current delivery controls accept them.

The reference editor validates saved sections and copy before preview, download and scheduling. Images must pass the existing brand-asset checks and CTA links stay on the brand website. Owners can edit an existing line of email copy or ask GROS for a rewrite. A suggestion becomes part of the draft after the owner saves it. The full chat can also start with the draft subject and excerpt.

## Verification

The previous backend head passed GitHub CI, database and browser jobs. This pass adds authenticated browser coverage for the New menu and Calendar/List, plus focused tests for dated overflow, sent metrics, permitted design sources, added sections, SMS-only setup and exclusion of non-opener follow-ups from broad audiences. Live provider acceptance still uses a designated test workspace.

Local verification passed 882 affected tests and 71 PostgreSQL smoke assertions. A Chromium smoke test opened the rendered `/plan` page in demo mode and exercised Calendar/List, all three New paths, Escape, and the unavailable-chat and library states. The authenticated browser workflow covers the saved workspace separately.

## Campaigns artboard correction

The owner supplied the same 24-screen export with a request to match its presentation point for point. Campaigns uses the artboard's Urbanist font, month toolbar, calendar cells, date-grouped list, recommendation and reference shelves, modal sizes, sequence step order, compact setup questions, status progress and reference section picker. The new CSS and component variants apply through `/plan`.

At a 1440 px viewport, Chromium measured the month heading, calendar position and width, and the first in-month calendar cell at the reference coordinates. The demo build rendered the calendar without the attachment's sample campaigns. The build uses authenticated data for list rows, provider state, recommendations and email previews. Browser smoke covered Calendar/List, New and the sequence step controls. Hosted browser checks cover the saved, authenticated workspace.

A populated local fixture matched the reference card positions and dimensions for a scheduled and a sent campaign. Chromium exercised the campaign previews, progress, cached results and resend guidance. The New dialog measured 800 × 292 px. On a large viewport, the four sequence steps measured 1200 px wide and 720, 720, 920 and 900 px tall respectively, matching the export. The dialogs stayed within the viewport at 1440, 1080 and 375 px widths.

The first hosted browser run found that Chromium consumed Escape to clear a focused sequence search input. The planner now handles that keystroke and closes. The browser assertions check that Escape closes from search and that the Paused control exposes the saved delivery mode. A local Chromium run repeated both interactions at 1440 and 375 px, then walked Product drop, Restock and Sale to their date steps. The 240 Campaigns unit tests and TypeScript passed.
