export const clientDesignPlaybookKey = 'client-claude-email-design'
export const clientDesignPlaybookVersion = '2026-12-18.1'

export const clientDesignInstructions = `Design one mobile email using the job supplied by GROS.
Use the reference to understand the section order, spacing, backgrounds, gradients, curves, accents and image framing. Rebuild with the store's own images and voice. Do not reuse the reference's wording, branding or assets.
Use the selected product identities, exact approved catalog packshots, URLs and verified prices. If no price or offer is approved, leave it out. Use only the approved claims in the brief. A catalog-only build is fine when an image tool is unavailable. For generated scenes use the client image tool, register the resulting URLs with add_asset and keep all words, prices and buttons as live HTML.
Build at 375 px. Use table-compatible email markup, accessible contrast, exact image dimensions and clear alt text. Add utm_source, utm_medium and utm_campaign to store links. Include the GROS footer tags for unsubscribe, preferences, web view, organization name and address. Keep HTML below 100 KB.
Provide subject, preview_text, complete html, ordered sections and the ids of the assets actually used. Provide the HTML for each section as it occurs in the complete email. Section kinds are image, live_text and button. Self-review the mobile result and inspect each product before submitting.
Use the lease and version returned by the connector. Repair the exact QA issues and resubmit at most twice. If the issues continue, report the problem. After a pass, use the job's delivery tool and respect the owner's review mode.`
