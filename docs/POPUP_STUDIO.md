# Popup studio and Klaviyo delivery

Owner request, 9 December 2026 (POP-STUDIO-002): redesign the popup editor around the preview and a conversation; expose the teaser and investigate faithful Klaviyo publication.

## Editor

- A single name/action bar. No duplicate visible page title.
- Preview at left, contextual Ask GROS at right. Teaser, Design (for reveal templates), Questions, Sign-up and Success are directly selectable. Desktop/mobile controls remain available.
- Settings changes the selected step. Display holds page/device/timing rules and the existing advanced brand/consent controls.
- Teaser text, position, pill/rectangle shape, dismissal and before/after behavior persist in popup content. Defaults preserve old popups. The storefront loader and native export consume these settings.
- AI returns a validated patch to the local draft. The owner can inspect, undo and save. Chat cannot publish, alter the list/origins/consent/offer or invent an asset URL. Brand memory, prompt versions, run logging and budget metering use the existing agent runtime. The popup editor prompt is in the admin prompt registry.
- Publication has a review dialog with concrete missing setup and design differences. Sample lists are rejected on the server.

## What “exact” requires

The GROS storefront embed uses the same compiled document and reviewed runtime as the preview. This is the route for preserving the custom layout and supported interactions. It sends subscriptions to Klaviyo through the existing server adapter, but the popup itself is hosted by GROS, not as an editable native Klaviyo form. Do not install both renderers for the same popup on the same pages.

A native Klaviyo form is a conversion to Klaviyo's supported blocks, not arbitrary HTML/CSS/JavaScript import. The existing export sanitizes custom HTML, uses native fields/buttons/questions and shows a coupon on success. A custom card-reveal interaction is not reproduced by this exporter. Native controls and step geometry can differ. Brand font loading and mobile layout require a check in the actual Klaviyo-rendered form; passing compiler/unit tests does not prove pixel parity.

| Requirement               | Native Klaviyo form                                         | GROS embed                                            |
| ------------------------- | ----------------------------------------------------------- | ----------------------------------------------------- |
| Customer destination      | Real list in the connected account                          | Same real list through the subscription adapter       |
| Form display              | Klaviyo onsite JavaScript must be installed                 | GROS embed script must be installed                   |
| Permissions               | Forms read/write; list read for validation                  | Existing subscription-write permission and connection |
| Uploaded layout           | Sanitized custom HTML plus native controls                  | Same compiled document as the GROS preview            |
| Custom reveal interaction | Not supported by the current native exporter                | Reviewed reveal runtime                               |
| Teaser                    | Exported with timing/position/style/dismissal               | Loader honors timing/position/style/dismissal         |
| Submission cooldown       | Current exporter uses Klaviyo's shared close/submit timeout | Separate close and submission periods                 |
| Successful publish        | Publish job then Get Form confirms status                   | Published GROS payload plus verified store install    |

## Safe native update path

1. Validate selected active offer, privacy/consent, website origins and actual list.
2. Create new forms in draft. For an existing form, GET its complete definition, preserve live versions and version IDs, and replace only the one draft. Refuse A/B tests or a live-only definition rather than silently overwriting or creating a duplicate.
3. Submit the publish job and read back the form status before reporting live. Keep a newly created form ID even if publishing subsequently fails, so a retry can reuse it. Unknown create outcomes still require reconciliation; do not claim exactly-once creation after a network timeout.
4. Check the actual store on desktop and mobile: teaser/open/close, questions and properties, consent, real-list destination, success/coupon and targeting exclusions.

No real popup or subscription is published as part of this editor change. Native visual parity and a real visitor submission are separate live acceptance checks.

## Primary references

- [Klaviyo form teasers](https://help.klaviyo.com/hc/en-us/articles/4411540984859)
- [Targeting and behavior](https://help.klaviyo.com/hc/en-us/articles/4413544555547)
- [Forms API overview](https://developers.klaviyo.com/en/reference/forms)
- [Create Form, revision 2026-10-15](https://developers.klaviyo.com/en/reference/create_form)
- [Official OpenAPI schema](https://raw.githubusercontent.com/klaviyo/openapi/2026-10-15/openapi/stable/apis/create_form.json)
